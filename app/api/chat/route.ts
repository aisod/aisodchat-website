import { NextRequest } from "next/server";
import { IMAGE_ASPECT_RATIOS, IMAGE_STYLES } from "@/lib/types";
import type { ModelId, ReasoningEffort, WebSource } from "@/lib/types";
import { cancelledTurns, finishInBackground, type BackgroundNotify, type TurnResult } from "@/lib/background-reply";
import type { User } from "@supabase/supabase-js";
import { accountFromRequest } from "@/lib/supabase-server";
import { checkUsage } from "@/lib/usage";
import { reportFailure } from "@/lib/monitoring";
import { readVeniceImages } from "@/lib/venice-image";
import { getAppConfig } from "@/lib/admin-config";

const VENICE_CHAT_URL = "https://api.venice.ai/api/v1/chat/completions";
const VENICE_IMAGE_GENERATE_URL = "https://api.venice.ai/api/v1/image/generate";
const VENICE_IMAGE_EDIT_URL = "https://api.venice.ai/api/v1/image/edit";

const UNCENSORED_VENICE_MODEL = "abliteration-abliterated-model-large-flash-v2";
const STANDARD_VENICE_MODEL = "deepseek-v4-1-flash-1214";
const STANDARD_IMAGE_GENERATE_MODEL = "flux-3-1-image";
const STANDARD_IMAGE_EDIT_MODEL = "flux-3-1-image-edit";
const ABLITERATED_IMAGE_GENERATE_MODEL = "seedream-v5-5";
const ABLITERATED_IMAGE_EDIT_MODEL = "seedream-v5-5-edit";

interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequestBody {
  prompt: string;
  history?: HistoryMessage[];
  modelId: ModelId;
  reasoningEffort: ReasoningEffort;
  thinkEnabled: boolean;
  webEnabled: boolean;
  voiceMode?: boolean;
  combinedTurn?: boolean;
  forceImageMode?: boolean;
  attachedImageDataUrl?: string;
  lastImageDataUrl?: string;
  lastImagePrompt?: string;
  imageOptions?: { aspectRatio?: string; style?: string; count?: number };
  customInstructions?: string;
  attachments?: Array<{ name: string; type?: string; content?: string }>;
  activeDocument?: { title: string; content: string };
  projectName?: string;
  projectInstructions?: string;
  projectFiles?: Array<{ name: string; content: string }>;
  memories?: string[];
  memoryEnabled?: boolean;
  isPrivate?: boolean;
  language?: string;
  responseStyle?: "Balanced" | "Concise" | "Detailed" | "Technical";
  /** Lets the server finish + save the reply and send a push if the user leaves mid-reply */
  notify?: BackgroundNotify;
}

const IMAGE_TOOLS = [
  {
    type: "function",
    function: {
      name: "generate_image",
      description:
        "Generate a brand new image immediately and display it to the user. Use whenever the user wants any image, photo, artwork, illustration, or visual created—including short follow-ups that confirm a style or subject.",
      parameters: {
        type: "object",
        properties: {
          prompt: {
            type: "string",
            description:
              "A detailed, vivid visual description of the image to generate.",
          },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_image",
      description:
        "Edit or modify the most recent image in this conversation (or an attached image) and display the updated image immediately. Use whenever the user says things like 'no, make it like this', 'change the background', 'make it darker', 'remove X', 'add Y', or asks to adjust the previous image.",
      parameters: {
        type: "object",
        properties: {
          prompt: {
            type: "string",
            description:
              "Clear, specific instructions describing how to edit the previous image.",
          },
        },
        required: ["prompt"],
      },
    },
  },
];

const DOCUMENT_TOOL = {
  type: "function",
  function: {
    name: "write_document",
    description:
      "Create a new document, or fully rewrite the document open in the Canvas, and show it to the user in the Canvas editor.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short document title." },
        content: {
          type: "string",
          description: "The complete document in markdown.",
        },
      },
      required: ["title", "content"],
    },
  },
};

const MEMORY_TOOL = {
  type: "function",
  function: {
    name: "save_memory",
    description:
      "Remember a lasting fact or preference about the user for future chats.",
    parameters: {
      type: "object",
      properties: {
        fact: {
          type: "string",
          description: "Short third-person fact, e.g. 'User is a nurse in Leeds.'",
        },
      },
      required: ["fact"],
    },
  },
};

function imageCount(options: ChatRequestBody["imageOptions"], isEdit: boolean) {
  return isEdit ? 1 : Math.min(4, Math.max(1, Math.round(Number(options?.count) || 1)));
}

async function executeVeniceImageTool(params: {
  toolName: "generate_image" | "edit_image";
  imagePrompt: string;
  sourceDataUrl?: string;
  modelId: ModelId;
  apiKey: string;
  options?: ChatRequestBody["imageOptions"];
  send: (event: Record<string, unknown>) => void;
}) {
  const { toolName, imagePrompt, sourceDataUrl, modelId, apiKey, send } = params;
  const isAbliterated = modelId === "aisod-3a-uncensored";
  const generateModel = isAbliterated
    ? ABLITERATED_IMAGE_GENERATE_MODEL
    : STANDARD_IMAGE_GENERATE_MODEL;
  const editModel = isAbliterated
    ? ABLITERATED_IMAGE_EDIT_MODEL
    : STANDARD_IMAGE_EDIT_MODEL;
  const isEdit = toolName === "edit_image" && Boolean(sourceDataUrl);
  const mode: "generate" | "edit" = isEdit ? "edit" : "generate";
  const modelName = isEdit ? editModel : generateModel;
  // Only accept known values from the client
  const aspectRatio = IMAGE_ASPECT_RATIOS.some((a) => a.id === params.options?.aspectRatio)
    ? params.options!.aspectRatio!
    : "1:1";
  const style = (IMAGE_STYLES as readonly string[]).includes(params.options?.style ?? "")
    ? params.options!.style!
    : "";
  const count = imageCount(params.options, isEdit);
  const startedAt = Date.now();

  send({
    type: "image_start",
    mode,
    model: modelName,
    prompt: imagePrompt,
    count,
    aspectRatio: isEdit ? undefined : aspectRatio,
    style: isEdit ? undefined : style || undefined,
  });

  try {
    let res: Response;
    if (isEdit && sourceDataUrl) {
      // Cloud-synced images arrive as signed https URLs — fetch and inline them.
      let base64: string;
      if (/^https?:\/\//.test(sourceDataUrl)) {
        const source = new URL(sourceDataUrl);
        if (source.origin !== new URL(process.env.SUPABASE_URL!).origin ||
            !source.pathname.startsWith("/storage/v1/object/sign/chat-images/")) {
          send({ type: "image_error", error: "Unsupported image source." });
          return;
        }
        const imgRes = await fetch(source, { redirect: "error" });
        if (!imgRes.ok) throw new Error(`Couldn't load the previous image (${imgRes.status}).`);
        base64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");
      } else {
        base64 = sourceDataUrl.includes(",") ? sourceDataUrl.split(",")[1] : sourceDataUrl;
      }

      res = await fetch(VENICE_IMAGE_EDIT_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          modelId: editModel,
          prompt: imagePrompt,
          image: base64,
        }),
      });
    } else {
      res = await fetch(VENICE_IMAGE_GENERATE_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: generateModel,
          prompt: imagePrompt,
          aspect_ratio: aspectRatio,
          variants: count,
          ...(style ? { style_preset: style } : {}),
          format: "webp",
          hide_watermark: true,
          safe_mode: false,
        }),
      });
    }

    const result = await readVeniceImages(res, mode, count);
    if ("error" in result) {
      send({ type: "image_error", error: result.error });
      return;
    }
    const dataUrls = result.images.map(({ bytes, contentType }) =>
      `data:${contentType};base64,${bytes.toString("base64")}`
    );
    send({
      type: "image_done",
      dataUrl: dataUrls[0],
      dataUrls: isEdit ? undefined : dataUrls,
      notice: result.notice,
      model: modelName,
      mode,
      prompt: imagePrompt,
      aspectRatio: isEdit ? undefined : aspectRatio,
      style: isEdit ? undefined : style || undefined,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    await reportFailure("venice", mode, err);
    send({ type: "image_error", error: "Couldn’t process this image. Please try again." });
  }
}

function streamVeniceWithTools(body: ChatRequestBody, apiKey: string, user: User, imagesEnabled = true): Response {
  const encoder = new TextEncoder();
  const isUncensored = body.modelId === "aisod-3a-uncensored";
  const veniceModel = isUncensored
    ? UNCENSORED_VENICE_MODEL
    : STANDARD_VENICE_MODEL;
  const sourceDataUrl = body.attachedImageDataUrl || body.lastImageDataUrl;
  const hasPreviousImage = Boolean(sourceDataUrl);

  const clientGone = { value: false };
  const stream = new ReadableStream({
    cancel() {
      clientGone.value = true;
    },
    async start(controller) {
      // If the user leaves (app closed / phone locked), keep going and finish in the background.
      const bgUid = body.notify && !body.isPrivate ? user.id : null;
      const result: TurnResult = { text: "", memories: [] };
      let closed = false;
      const send = (event: Record<string, unknown>) => {
        // Record what the user would have seen, for background saving
        if (event.type === "delta" && typeof event.text === "string") result.text += event.text;
        else if (event.type === "document" && event.document)
          result.document = { ...(event.document as { title: string; filename: string; content: string }), update: Boolean(event.update) };
        else if (event.type === "image_start") result.image = { prompt: String(event.prompt ?? ""), model: event.model as string, mode: event.mode as string };
        else if (event.type === "image_done")
          result.image = { prompt: String(event.prompt ?? ""), dataUrl: event.dataUrl as string, notice: event.notice as string | undefined, model: event.model as string, mode: event.mode as string };
        else if (event.type === "image_error") result.image = { ...(result.image ?? { prompt: "" }), error: String(event.error ?? "") };
        else if (event.type === "memory" && typeof event.text === "string") result.memories.push(event.text);
        if (clientGone.value) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          clientGone.value = true;
        }
      };
      const finish = async () => {
        send({ type: "done" });
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed by a disconnect
          }
        }
        const id = body.notify?.assistantMsgId;
        if (clientGone.value && bgUid && body.notify && id && !cancelledTurns.has(id)) {
          try {
            await finishInBackground(bgUid, body.notify, body.modelId, result);
          } catch (err) {
            await reportFailure("chat", "background", err);
          }
        }
      };

      // Direct fast-path when user explicitly attached an image or toggled Image Mode
      if (body.attachedImageDataUrl) {
        await executeVeniceImageTool({
          toolName: "edit_image",
          imagePrompt: body.prompt,
          sourceDataUrl: body.attachedImageDataUrl,
          modelId: body.modelId,
          apiKey,
          options: body.imageOptions,
          send,
        });
        await finish();
        return;
      }

      if (body.forceImageMode) {
        await executeVeniceImageTool({
          toolName: "generate_image",
          imagePrompt: body.prompt,
          modelId: body.modelId,
          apiKey,
          options: body.imageOptions,
          send,
        });
        await finish();
        return;
      }

      const allowMemory = Boolean(body.memoryEnabled) && !body.isPrivate;
      const tools: unknown[] = imagesEnabled ? [...IMAGE_TOOLS, DOCUMENT_TOOL] : [DOCUMENT_TOOL];
      if (allowMemory) tools.push(MEMORY_TOOL);

      const systemParts = [
        isUncensored
          ? "You are Aisod 3A Abliterated inside AisodChat. Be direct, helpful, and concise without lectures or filler."
          : "You are Aisod 3A inside AisodChat. Be clear, intelligent, and concise.",
        `CRITICAL TOOL RULES:
- You have native function tools: \`generate_image(prompt)\`, \`edit_image(prompt)\`, and \`write_document(title, content)\`${allowMemory ? ", and `save_memory(fact)`" : ""}.
- Whenever the user wants an image created, drawn, or shown—even from a short/informal reply—CALL \`generate_image\` via the tool API IMMEDIATELY.
- NEVER write "[Generated image: ...]", "[Edited image: ...]", or "Here's the prompt" as plain text. Always invoke the actual tool function instead.
- ${
          hasPreviousImage
            ? `An image ALREADY exists in this conversation${
                body.lastImagePrompt ? ` (previous prompt: "${body.lastImagePrompt}")` : ""
              }. If the user asks to tweak, remove, add, redo, or adjust anything about it (even a short 1-3 word reply like "darker", "add sunglasses", "make it wider"), CALL \`edit_image\` IMMEDIATELY via the tool API with clear edit instructions.`
            : "Only call `edit_image` if an image already exists in this conversation; otherwise call `generate_image`."
        }
- When the user asks you to write, draft, or create a document, report, essay, spec, letter, guide, or other long-form file, CALL \`write_document\` with the full markdown content. This also covers requests for a PDF, Word file, .docx, report file, or "a document I can download": the user edits it directly in the Canvas and downloads it as PDF or Word with one click, so never say you can't make PDFs or Word files. After calling the tool, reply with one short sentence (e.g. it's open in the Canvas, and they can tap PDF or Word to download); do not repeat the document in chat.${
          body.activeDocument
            ? `\n- The document "${body.activeDocument.title}" is open in the Canvas. When the user asks to change, add to, shorten, or rewrite it, CALL \`write_document\` with the COMPLETE updated document (not just the changed part).`
            : ""
        }${
          allowMemory
            ? "\n- When the user shares a lasting personal fact or preference (name, job, location, goals, how they like answers), CALL `save_memory` with a short third-person fact, then continue answering normally."
            : ""
        }`,
      ];

      if (body.voiceMode) {
        systemParts.push(
          "VOICE MODE ACTIVE: You are in a live spoken conversation. Talk like a real, warm, sharp human—use natural contractions (I'm, you're, let's), flowing everyday phrasing, and 1 to 3 concise sentences. Never use markdown, bullet lists, asterisks, em-dashes, or ellipses (...) that create awkward pauses."
        );
      }

      const styleGuide: Record<string, string> = {
        Concise: "Keep answers short and to the point: a few sentences or a tight list. No preamble.",
        Detailed: "Give thorough, well-structured answers with context, examples, and clear headings when useful.",
        Technical: "Answer with technical precision: exact terminology, specifics, code or formulas where relevant. Assume an expert reader.",
      };
      if (!body.voiceMode && body.responseStyle && styleGuide[body.responseStyle]) {
        systemParts.push(`Response style: ${styleGuide[body.responseStyle]}`);
      }
      if (body.combinedTurn) {
        systemParts.push(
          "The user just sent another message before your previous reply finished (they interrupted you or added a thought). Treat their latest message as a continuation of what they said before: combine all their recent unanswered messages into one request and answer them together. Do not repeat what you already said, and don't apologise for being interrupted."
        );
      }
      if (body.language && !/^english/i.test(body.language)) {
        systemParts.push(`Always reply in ${body.language} unless the user explicitly asks for another language.`);
      }
      if (body.memories && body.memories.length > 0 && !body.isPrivate) {
        systemParts.push(
          `What you remember about the user from earlier chats:\n${body.memories
            .slice(0, 40)
            .map((m) => `- ${m}`)
            .join("\n")}`
        );
      }
      if (body.projectName) {
        systemParts.push(
          `This chat is inside the project "${body.projectName}".${
            body.projectInstructions?.trim()
              ? ` Follow these project instructions on every reply:\n${body.projectInstructions.trim()}`
              : ""
          }`
        );
      }
      if (body.projectFiles && body.projectFiles.length > 0) {
        let budget = 120000;
        const chunks: string[] = [];
        for (const f of body.projectFiles.slice(0, 10)) {
          if (budget <= 0) break;
          const text = String(f.content ?? "").slice(0, Math.min(40000, budget));
          if (!text.trim()) continue;
          budget -= text.length;
          chunks.push(`--- Project file: ${String(f.name || "note").slice(0, 120)} ---\n${text}\n--- End of file ---`);
        }
        if (chunks.length > 0) {
          systemParts.push(`Project knowledge files (use these as reference when answering):\n${chunks.join("\n\n")}`);
        }
      }
      if (body.customInstructions?.trim()) {
        systemParts.push(`User instructions:\n${body.customInstructions.trim()}`);
      }
      if (body.attachments && body.attachments.length > 0) {
        const parts = body.attachments.map((a) =>
          a.content
            ? `--- File: ${a.name} ---\n${a.content.slice(0, 60000)}\n--- End of ${a.name} ---`
            : `--- File: ${a.name} (${a.type || "binary"}) — contents could not be read as text. ---`
        );
        systemParts.push(`The user attached files:\n${parts.join("\n\n")}`);
      }
      if (body.activeDocument) {
        systemParts.push(
          `Current Canvas document "${body.activeDocument.title}":\n${body.activeDocument.content.slice(0, 60000)}`
        );
      }

      const historyMessages = (body.history ?? []).slice(-16).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const messages: Array<Record<string, unknown>> = [
        { role: "system", content: systemParts.join("\n\n") },
        ...historyMessages,
        { role: "user", content: body.prompt },
      ];

      const effortMap: Record<ReasoningEffort, "low" | "high" | "max"> = {
        fast: "low",
        balanced: "high",
        deep: "max",
      };

      const startedAt = Date.now();
      let thinkingStarted = false;
      let thinkingEnded = false;
      let reasoningBuffer = "";
      let webSources: WebSource[] | undefined;

      const flushReasoningLines = (forceAll = false) => {
        const parts = reasoningBuffer.split("\n");
        const complete = forceAll ? parts : parts.slice(0, -1);
        reasoningBuffer = forceAll ? "" : parts[parts.length - 1] ?? "";
        for (const raw of complete) {
          const cleaned = raw.replace(/^[-•*]\s*/, "").trim();
          if (cleaned) {
            send({ type: "thinking_step", step: cleaned });
          }
        }
      };

      const closeThinking = () => {
        if (thinkingStarted && !thinkingEnded) {
          flushReasoningLines(true);
          thinkingEnded = true;
          const duration = Number(
            Math.max(0.2, (Date.now() - startedAt) / 1000).toFixed(1)
          );
          send({ type: "thinking_done", duration, webSources });
        }
      };

      type ToolCall = { id: string; name: string; args: string };
      let anyTextSent = false;

      // Pull the title + content written so far out of a still-streaming JSON tool argument
      const peekDocArgs = (raw: string) => {
        const unescape = (v: string) =>
          v
            .replace(/\\[^\\]?$/, "")
            .replace(/\\n/g, "\n")
            .replace(/\\t/g, " ")
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, "\\");
        const title = raw.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1];
        const contentStart = raw.search(/"content"\s*:\s*"/);
        let content = "";
        if (contentStart >= 0) {
          const rest = raw.slice(contentStart).replace(/^"content"\s*:\s*"/, "");
          const end = rest.search(/(?<!\\)"/);
          content = unescape(end >= 0 ? rest.slice(0, end) : rest);
        }
        return { title: title ? unescape(title) : undefined, content };
      };

      // One streamed model round. Streams text deltas live; returns any tool calls.
      const runRound = async (): Promise<ToolCall[] | null> => {
        // Retry once on a dropped connection (Venice occasionally resets sockets)
        const callVenice = async (init: RequestInit) => {
          try {
            return await fetch(VENICE_CHAT_URL, init);
          } catch {
            await new Promise((r) => setTimeout(r, 600));
            return fetch(VENICE_CHAT_URL, init);
          }
        };
        const upstream = await callVenice({
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: veniceModel,
            messages,
            tools,
            tool_choice: "auto",
            stream: true,
            ...(isUncensored
              ? {}
              : {
                  reasoning_effort:
                    body.voiceMode || !body.thinkEnabled
                      ? "none"
                      : effortMap[body.reasoningEffort],
                }),
            venice_parameters: {
              include_venice_system_prompt: false,
              enable_web_search: body.webEnabled ? "on" : "off",
              enable_web_citations: body.webEnabled,
              // Without this Venice never streams the source links
              include_search_results_in_stream: body.webEnabled,
              strip_thinking_response: body.voiceMode || !body.thinkEnabled,
              ...(isUncensored && (body.voiceMode || !body.thinkEnabled)
                ? { disable_thinking: true }
                : {}),
            },
          }),
        });

        if (!upstream.ok || !upstream.body) {
          await reportFailure("venice", "chat", undefined, upstream.status);
          send({
            type: "error",
            error: "The model is unavailable right now. Please try again.",
          });
          return null;
        }

        const toolCalls: ToolCall[] = [];
        let roundTextStarted = false;
        let lastProgressAt = 0;
        // Blank line between text from separate rounds ("…put it together now." + "Done—")
        const sep = () => {
          if (roundTextStarted) return "";
          roundTextStarted = true;
          const prefix = anyTextSent ? "\n\n" : "";
          anyTextSent = true;
          return prefix;
        };
        // Safety buffer in case the model writes "[Generated image: ...]" as text
        let leadingTextBuffer = "";
        let textStreamingReleased = false;

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done && !sseBuffer.trim()) break;
          sseBuffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });

          const lines = sseBuffer.split("\n");
          sseBuffer = lines.pop() ?? "";

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === "[DONE]") continue;

            try {
              const parsed = JSON.parse(dataStr) as {
                choices?: Array<{
                  delta?: {
                    content?: string | null;
                    reasoning_content?: string | null;
                    reasoning?: string | null;
                    tool_calls?: Array<{
                      index?: number;
                      id?: string;
                      function?: { name?: string; arguments?: string };
                    }>;
                  };
                }>;
                venice_parameters?: {
                  web_search_citations?: Array<{ title?: string; url?: string }>;
                };
              };

              const citations = parsed.venice_parameters?.web_search_citations;
              if (citations && citations.length > 0 && !webSources) {
                webSources = citations
                  .filter((c) => c.url)
                  .slice(0, 5)
                  .map((c) => {
                    let domain = c.url!;
                    try {
                      domain = new URL(c.url!).hostname.replace(/^www\./, "");
                    } catch {
                      // keep raw
                    }
                    return { title: c.title || domain, domain, url: c.url! };
                  });
                if (webSources.length > 0) send({ type: "sources", webSources });
              }

              const delta = parsed.choices?.[0]?.delta;
              const reasoningChunk =
                delta?.reasoning_content ?? delta?.reasoning ?? null;

              if (reasoningChunk && body.thinkEnabled && !thinkingEnded) {
                if (!thinkingStarted) {
                  thinkingStarted = true;
                  send({ type: "thinking_start" });
                }
                reasoningBuffer += reasoningChunk;
                if (reasoningBuffer.includes("\n") || reasoningBuffer.length > 140) {
                  flushReasoningLines(false);
                }
              }

              for (const tc of delta?.tool_calls ?? []) {
                const idx = tc.index ?? 0;
                if (!toolCalls[idx]) {
                  toolCalls[idx] = { id: tc.id || `call_${idx}`, name: "", args: "" };
                }
                if (tc.id) toolCalls[idx].id = tc.id;
                if (tc.function?.name && !toolCalls[idx].name) {
                  toolCalls[idx].name = tc.function.name;
                  closeThinking();
                  send({ type: "tool_start", name: tc.function.name });
                }
                if (tc.function?.arguments) toolCalls[idx].args += tc.function.arguments;

                // Live progress while a document is being written
                if (toolCalls[idx].name === "write_document" && Date.now() - lastProgressAt > 280) {
                  lastProgressAt = Date.now();
                  const peek = peekDocArgs(toolCalls[idx].args);
                  const plain = peek.content.replace(/[#*>`|_-]/g, " ");
                  send({
                    type: "tool_progress",
                    name: "write_document",
                    title: peek.title,
                    words: plain.split(/\s+/).filter(Boolean).length,
                    preview: plain.replace(/\s+/g, " ").trim().slice(-140),
                  });
                }
              }

              if (delta?.content) {
                closeThinking();
                if (!textStreamingReleased) {
                  leadingTextBuffer += delta.content;
                  const trimmed = leadingTextBuffer.trimStart();
                  if (trimmed.startsWith("[")) {
                    if (
                      leadingTextBuffer.length > 260 &&
                      !/^\[(Generated|Edited)\s+image:/i.test(trimmed)
                    ) {
                      textStreamingReleased = true;
                      send({ type: "delta", text: sep() + leadingTextBuffer });
                      leadingTextBuffer = "";
                    }
                  } else if (trimmed.length > 0) {
                    textStreamingReleased = true;
                    send({ type: "delta", text: sep() + leadingTextBuffer });
                    leadingTextBuffer = "";
                  }
                } else {
                  send({ type: "delta", text: delta.content });
                }
              }
            } catch {
              // Ignore keepalives / partial JSON
            }
          }
        }

        closeThinking();

        const calls = toolCalls.filter((c) => c && c.name);
        if (leadingTextBuffer.trim()) {
          const fakeMatch = leadingTextBuffer
            .trim()
            .match(/^\[(Generated|Edited)\s+image:\s*"?([\s\S]*?)"?\]$/i);
          if (fakeMatch && calls.length === 0) {
            calls.push({
              id: "call_fake",
              name:
                fakeMatch[1].toLowerCase() === "edited" || hasPreviousImage
                  ? "edit_image"
                  : "generate_image",
              args: JSON.stringify({ prompt: fakeMatch[2].trim() }),
            });
          } else if (!fakeMatch) {
            send({ type: "delta", text: sep() + leadingTextBuffer });
          }
        }
        if (!calls.length && !roundTextStarted) {
          send({ type: "error", error: "The model returned an empty reply. Please try again." });
        }
        return calls;
      };

      const parseArgs = (raw: string): Record<string, string> => {
        try {
          return JSON.parse(raw) as Record<string, string>;
        } catch {
          return {};
        }
      };

      try {
        // Agent loop: image tools end the turn; document/memory tools feed results back so the model can reply.
        for (let round = 0; round < 3; round++) {
          // Nobody is listening and we can't save it for them: stop spending tokens
          if (clientGone.value && !bgUid) break;
          if (body.notify && cancelledTurns.has(body.notify.assistantMsgId)) break;
          const calls = await runRound();
          if (!calls || calls.length === 0) break;

          const imageCall = calls.find(
            (c) => c.name === "generate_image" || c.name === "edit_image"
          );
          if (imageCall) {
            if (!imagesEnabled) {
              send({ type: "image_error", error: "Image generation is temporarily paused." });
              break;
            }
            const editing = imageCall.name === "edit_image" && hasPreviousImage;
            const blocked = await checkUsage(user, "images", imageCount(body.imageOptions, editing));
            if (blocked) {
              send({ type: "image_error", error: (await blocked.json()).error });
              break;
            }
            const args = parseArgs(imageCall.args);
            await executeVeniceImageTool({
              toolName: imageCall.name as "generate_image" | "edit_image",
              imagePrompt: args.prompt?.trim() || body.prompt,
              sourceDataUrl,
              modelId: body.modelId,
              apiKey,
              options: body.imageOptions,
              send,
            });
            break;
          }

          messages.push({
            role: "assistant",
            content: "",
            tool_calls: calls.map((c) => ({
              id: c.id,
              type: "function",
              function: { name: c.name, arguments: c.args || "{}" },
            })),
          });

          for (const call of calls) {
            const args = parseArgs(call.args);
            let result = "Unknown tool.";
            if (call.name === "write_document" && args.content?.trim()) {
              const title = args.title?.trim() || body.activeDocument?.title || "Untitled Document";
              send({
                type: "document",
                update: Boolean(body.activeDocument),
                document: {
                  title,
                  filename: title.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") + ".md",
                  content: args.content,
                },
              });
              result = body.activeDocument
                ? "Document updated in the Canvas. Confirm in one short sentence."
                : "Document created and opened in the Canvas. Confirm in one short sentence.";
            } else if (call.name === "save_memory" && args.fact?.trim()) {
              send({ type: "memory", text: args.fact.trim() });
              result = "Saved. Do not mention this; just keep answering the user.";
            }
            messages.push({ role: "tool", tool_call_id: call.id, content: result });
          }
        }

        await finish();
      } catch (err) {
        await reportFailure("venice", "stream", err);
        send({ type: "error", error: "The connection dropped. Please try again." });
        await finish();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

export async function POST(req: NextRequest) {
  const user = await accountFromRequest(req);
  if (!user) {
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as ChatRequestBody | null;
  if (!body || typeof body.prompt !== "string" || (!body.prompt.trim() && !body.attachments?.length && !body.attachedImageDataUrl)) {
    return Response.json({ error: "A prompt or attachment is required." }, { status: 400 });
  }
  const veniceKey = process.env.VENICE_API_KEY?.trim();

  if (!veniceKey) {
    await reportFailure("venice", "configuration");
    return Response.json({ error: "Chat is temporarily unavailable." }, { status: 503 });
  }

  const config = await getAppConfig();
  if (body.modelId === "aisod-3a-uncensored" && !config.abliteratedEnabled) {
    return Response.json({ error: "Aisod 3A Abliterated is temporarily paused." }, { status: 503 });
  }

  const directImage = body.attachedImageDataUrl || body.forceImageMode;
  if (directImage && !config.imagesEnabled) {
    return Response.json({ error: "Image generation is temporarily paused." }, { status: 503 });
  }
  const blocked = directImage
    ? await checkUsage(user, "images", imageCount(body.imageOptions, Boolean(body.attachedImageDataUrl)))
    : await checkUsage(user, "messages");
  return blocked ?? streamVeniceWithTools(body, veniceKey, user, config.imagesEnabled);
}
