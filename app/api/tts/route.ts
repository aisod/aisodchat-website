import { NextRequest, NextResponse } from "next/server";
import type { VoicePresetId } from "@/lib/types";

const VENICE_TTS_URL = "https://api.venice.ai/api/v1/audio/speech";

const PRESET_TO_VOICE: Record<VoicePresetId, string> = {
  nova: "ara",
  atlas: "atlas",
  echo: "eve",
  orion: "orion",
};

interface TtsRequestBody {
  text: string;
  preset?: VoicePresetId;
  speed?: number;
}

function cleanForHumanSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " I put the code in the chat for you. ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#>~]/g, "")
    .replace(/\.\.\.+/g, ", ")
    .replace(/[—–]/g, ", ")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 1200);
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing VENICE_API_KEY in .env" },
      { status: 500 }
    );
  }

  const body = (await req.json()) as TtsRequestBody;
  const cleaned = cleanForHumanSpeech(body.text || "");
  if (!cleaned) {
    return NextResponse.json({ error: "Empty text" }, { status: 400 });
  }

  const voice = PRESET_TO_VOICE[body.preset ?? "nova"] ?? "ara";
  const speed = Math.min(1.3, Math.max(0.8, Number(body.speed ?? 1.0)));

  try {
    const upstream = await fetch(VENICE_TTS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "tts-xai-v1",
        voice,
        input: cleaned,
        speed,
        response_format: "mp3",
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => upstream.statusText);
      return NextResponse.json(
        { error: `TTS error (${upstream.status}): ${errText.slice(0, 200)}` },
        { status: upstream.status }
      );
    }

    const audioBuffer = await upstream.arrayBuffer();
    return new Response(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
