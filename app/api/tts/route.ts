import { NextRequest, NextResponse } from "next/server";
import { accountFromRequest } from "@/lib/supabase-server";
import { checkUsage } from "@/lib/usage";
import { reportFailure } from "@/lib/monitoring";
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
  const account = await accountFromRequest(req);
  if (!account) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Voice playback is temporarily unavailable." },
      { status: 500 }
    );
  }

  const body = (await req.json().catch(() => null)) as TtsRequestBody | null;
  if (!body || typeof body.text !== "string") {
    return NextResponse.json({ error: "Text is required." }, { status: 400 });
  }
  const cleaned = cleanForHumanSpeech(body.text);
  if (!cleaned) {
    return NextResponse.json({ error: "Empty text" }, { status: 400 });
  }

  const blocked = await checkUsage(account, "voice");
  if (blocked) return blocked;

  const voice = body.preset && Object.hasOwn(PRESET_TO_VOICE, body.preset)
    ? PRESET_TO_VOICE[body.preset] : "ara";
  const speed = typeof body.speed === "number" && Number.isFinite(body.speed)
    ? Math.min(1.3, Math.max(0.8, body.speed)) : 1;

  try {
    const upstream = await fetch(VENICE_TTS_URL, {
      method: "POST",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(30000)]),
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
      await reportFailure("venice", "tts", undefined, upstream.status);
      return NextResponse.json(
        { error: "Voice playback is unavailable. Please try again." },
        { status: 502 }
      );
    }

    const audioBuffer = await upstream.arrayBuffer();
    if (!audioBuffer.byteLength || upstream.headers.get("content-type")?.includes("json")) {
      throw new Error("Missing speech audio");
    }
    return new Response(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (!req.signal.aborted) await reportFailure("venice", "tts", err);
    return NextResponse.json({ error: "Voice playback failed." }, { status: 502 });
  }
}
