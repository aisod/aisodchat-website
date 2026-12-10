import { NextRequest, NextResponse } from "next/server";
import type { ModelId } from "@/lib/types";

const VENICE_GENERATE_URL = "https://api.venice.ai/api/v1/image/generate";
const VENICE_EDIT_URL = "https://api.venice.ai/api/v1/image/edit";

const IMAGE_EDIT_MODEL = "qwen-image-3-edit";
const IMAGE_GENERATE_MODEL = "qwen-image-3";

interface ImageRequestBody {
  prompt: string;
  imageDataUrl?: string;
  modelId?: ModelId;
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing VENICE_API_KEY in .env" },
      { status: 500 }
    );
  }

  const body = (await req.json()) as ImageRequestBody;
  const prompt = body.prompt?.trim();
  if (!prompt) {
    return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
  }

  try {
    // 1. Image Edit mode (when a source image is provided) -> qwen-image-3-edit
    if (body.imageDataUrl) {
      const base64 = body.imageDataUrl.includes(",")
        ? body.imageDataUrl.split(",")[1]
        : body.imageDataUrl;

      const res = await fetch(VENICE_EDIT_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          modelId: IMAGE_EDIT_MODEL,
          prompt,
          image: base64,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return NextResponse.json(
          { error: `Venice edit error (${res.status}): ${errText.slice(0, 260)}` },
          { status: res.status }
        );
      }

      const contentType = res.headers.get("content-type") || "image/png";
      const arrayBuf = await res.arrayBuffer();
      const outBase64 = Buffer.from(arrayBuf).toString("base64");

      return NextResponse.json({
        dataUrl: `data:${contentType};base64,${outBase64}`,
        model: IMAGE_EDIT_MODEL,
        mode: "edit",
      });
    }

    // 2. Text-to-Image mode -> qwen-image-3 (Qwen Image 3 family)
    const res = await fetch(VENICE_GENERATE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: IMAGE_GENERATE_MODEL,
        prompt,
        width: 1024,
        height: 1024,
        format: "webp",
        hide_watermark: true,
        safe_mode: false,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      return NextResponse.json(
        { error: `Venice generate error (${res.status}): ${errText.slice(0, 260)}` },
        { status: res.status }
      );
    }

    const json = (await res.json()) as { images?: string[] };
    const first = json.images?.[0];
    if (!first) {
      return NextResponse.json(
        { error: "No image returned from Venice" },
        { status: 502 }
      );
    }

    return NextResponse.json({
      dataUrl: `data:image/webp;base64,${first}`,
      model: IMAGE_GENERATE_MODEL,
      mode: "generate",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
