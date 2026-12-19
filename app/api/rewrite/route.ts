import { NextRequest, NextResponse } from "next/server";
import { accountFromRequest } from "@/lib/supabase-server";
import { checkUsage } from "@/lib/usage";
import { reportFailure } from "@/lib/monitoring";

// Rewrites one line/paragraph of a Canvas document (Shorter / Clearer / Expand / custom).
export async function POST(req: NextRequest) {
  const account = await accountFromRequest(req);
  if (!account) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ error: "Missing VENICE_API_KEY in .env" }, { status: 500 });
  }

  const { text, instruction, context } = (await req.json()) as {
    text?: string;
    instruction?: string;
    context?: string;
  };
  if (!text?.trim() || !instruction?.trim()) {
    return NextResponse.json({ error: "text and instruction are required" }, { status: 400 });
  }

  const blocked = await checkUsage(account, "messages");
  if (blocked) return blocked;

  const res = await fetch("https://api.venice.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "deepseek-v4-1-flash-1214",
      reasoning_effort: "none",
      venice_parameters: { include_venice_system_prompt: false, strip_thinking_response: true },
      messages: [
        {
          role: "system",
          content:
            "You edit one passage of a markdown document. Return ONLY the rewritten passage as plain markdown on a single line—no quotes, no preamble, no explanation. Keep the same language and markdown style (bold, links).",
        },
        {
          role: "user",
          content: `Document context (for reference only):\n${(context ?? "").slice(0, 8000)}\n\nPassage to edit:\n${text}\n\nInstruction: ${instruction}`,
        },
      ],
    }),
  }).catch(() => null);

  if (!res || !res.ok) {
    await reportFailure("venice", "rewrite", undefined, res?.status);
    return NextResponse.json({ error: "Rewrite failed. Try again." }, { status: 502 });
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const out = json.choices?.[0]?.message?.content?.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!out) return NextResponse.json({ error: "Empty rewrite." }, { status: 502 });
  return NextResponse.json({ text: out.replace(/\n+/g, " ") });
}
