import { NextRequest, NextResponse } from "next/server";
import { accountFromRequest } from "@/lib/supabase-server";
import { checkUsage } from "@/lib/usage";
import { reportFailure } from "@/lib/monitoring";

// Short AI title for a new chat, from its first question and answer.
export async function POST(req: NextRequest) {
  const account = await accountFromRequest(req);
  if (!account) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) return NextResponse.json({ error: "Missing VENICE_API_KEY" }, { status: 500 });

  const { user, assistant } = (await req.json().catch(() => ({}))) as { user?: string; assistant?: string };
  if (!user?.trim()) return NextResponse.json({ error: "user is required" }, { status: 400 });

  const blocked = await checkUsage(account, "titles");
  if (blocked) return blocked;

  const res = await fetch("https://api.venice.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "deepseek-v4-1-flash-1214",
      reasoning_effort: "none",
      max_tokens: 128,
      venice_parameters: { include_venice_system_prompt: false, strip_thinking_response: true },
      messages: [
        {
          role: "system",
          content:
            "Write a short title (2 to 5 words) for this chat, in the user's language. Title case, no quotes, no emoji, no ending punctuation. Reply with the title only.",
        },
        {
          role: "user",
          content: `User: ${user.slice(0, 1500)}\n\nAssistant: ${(assistant ?? "").slice(0, 1500)}`,
        },
      ],
    }),
  }).catch(() => null);

  if (!res?.ok) {
    await reportFailure("venice", "title", undefined, res?.status);
    return NextResponse.json({ error: "Title failed" }, { status: 502 });
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const title = json.choices?.[0]?.message?.content
    ?.replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/["'`*#]/g, "")
    .split("\n")[0]
    .trim()
    .replace(/[.!?]+$/, "")
    .slice(0, 60);
  if (!title) return NextResponse.json({ error: "Empty title" }, { status: 502 });
  return NextResponse.json({ title });
}
