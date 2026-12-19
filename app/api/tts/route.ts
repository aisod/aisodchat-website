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
      { error: "Missing VENICE_API_KEY in .env" },
      { status: 500 }
    );
  }

  const body = (await req.json()) as TtsRequestBody;
  const cleaned = cleanForHumanSpeech(body.text || "");
  if (!cleaned) {
    return NextResponse.json({ error: "Empty text" }, { status: 400 });
  }

  const blocked = await checkUsage(account, "voice");
  if (blocked) return blocked;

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
      await reportFailure("venice", "tts", undefined, upstream.status);
      return NextResponse.json(
        { error: "Voice playback is unavailable. Please try again." },
        { status: 502 }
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
    await reportFailure("venice", "tts", err);
    return NextResponse.json({ error: "Voice playback failed." }, { status: 502 });
  }
}
