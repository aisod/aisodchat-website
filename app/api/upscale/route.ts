import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { accountFromRequest, supabaseAdmin } from "@/lib/supabase-server";
import { checkUsage } from "@/lib/usage";
import { reportFailure } from "@/lib/monitoring";
import { readVeniceImages } from "@/lib/venice-image";
import { getAppConfig } from "@/lib/admin-config";

const BUCKET = "chat-images";

// Upscales an image 2× with Venice and saves it straight to the user's storage folder.
// Returns a signed URL + storage path (the PNG is too big to send back through the function).
export async function POST(req: NextRequest) {
  const account = await accountFromRequest(req);
  const uid = account?.id;
  if (!uid) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const config = await getAppConfig();
  if (!config.imagesEnabled) {
    return NextResponse.json({ error: "Image tools are temporarily paused." }, { status: 503 });
  }
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) return NextResponse.json({ error: "Missing VENICE_API_KEY" }, { status: 500 });

  const { image } = (await req.json().catch(() => ({}))) as { image?: string };
  if (!image) return NextResponse.json({ error: "image is required" }, { status: 400 });

  let base64: string;
  if (/^https:\/\//.test(image)) {
    // Only our own Supabase storage links
    try {
      const origin = new URL(process.env.SUPABASE_URL as string).origin;
      const parsed = new URL(image);
      if (parsed.origin !== origin || !parsed.pathname.startsWith("/storage/v1/object/sign/chat-images/")) {
        return NextResponse.json({ error: "Unsupported image source" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Unsupported image source" }, { status: 400 });
    }
    const r = await fetch(image, { redirect: "error" });
    if (!r.ok) return NextResponse.json({ error: "Couldn't load the image" }, { status: 400 });
    base64 = Buffer.from(await r.arrayBuffer()).toString("base64");
  } else if (image.startsWith("data:image/")) {
    base64 = image.split(",")[1] ?? "";
  } else {
    return NextResponse.json({ error: "Unsupported image" }, { status: 400 });
  }

  const blocked = await checkUsage(account, "images");
  if (blocked) return blocked;

  const startedAt = Date.now();
  const res = await fetch("https://api.venice.ai/api/v1/image/upscale", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ image: base64, scale: 2 }),
  }).catch(() => null);
  const result = res && await readVeniceImages(res, "upscale").catch(() => null);
  if (!result) {
    await reportFailure("venice", "upscale", undefined, res?.status);
    return NextResponse.json({ error: "Upscale failed. Please try again." }, { status: 502 });
  }
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

  const { bytes, contentType } = result.images[0];
  const ext = contentType.includes("webp") ? "webp" : contentType.includes("jpeg") ? "jpg" : "png";
  const path = `${uid}/upscaled-${crypto.randomBytes(8).toString("hex")}.${ext}`;
  const admin = supabaseAdmin();
  const up = await admin.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
  if (up.error) {
    await reportFailure("storage", "save-upscale", up.error);
    return NextResponse.json({ error: "Couldn't save the upscaled image" }, { status: 500 });
  }
  const signed = await admin.storage.from(BUCKET).createSignedUrl(path, 60 * 60 * 24 * 7);
  if (!signed.data?.signedUrl) {
    await reportFailure("storage", "link-upscale", signed.error);
    return NextResponse.json({ error: "Couldn't link the upscaled image" }, { status: 500 });
  }

  return NextResponse.json({ path, url: signed.data.signedUrl, durationMs: Date.now() - startedAt });
}
