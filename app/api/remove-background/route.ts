import type { NextRequest } from "next/server";
import sharp from "sharp";
import { accountFromRequest } from "@/lib/supabase-server";
import { checkUsage } from "@/lib/usage";
import { readVeniceImages } from "@/lib/venice-image";
import { reportFailure } from "@/lib/monitoring";
import { getAppConfig } from "@/lib/admin-config";

export async function POST(req: NextRequest) {
  const user = await accountFromRequest(req);
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const config = await getAppConfig();
  if (!config.imagesEnabled) {
    return Response.json({ error: "Image tools are temporarily paused." }, { status: 503 });
  }
  const key = process.env.VENICE_API_KEY?.trim();
  if (!key) return Response.json({ error: "Image editing is unavailable." }, { status: 503 });

  const limit = 4 * 1024 * 1024;
  const tooLarge = () => Response.json({ error: "Resize the image to under 4 MB first." }, { status: 413 });
  if (Number(req.headers.get("content-length")) > limit) return tooLarge();
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length > limit) return tooLarge();
  const metadata = bytes.length && await sharp(bytes, { limitInputPixels: 8192 ** 2 }).metadata().catch(() => null);
  if (!metadata || !["png", "jpeg", "webp"].includes(metadata.format)) {
    return Response.json({ error: "Choose a PNG, JPEG or WebP image." }, { status: 400 });
  }
  const blocked = await checkUsage(user, "images");
  if (blocked) return blocked;
  try {
    const response = await fetch("https://api.venice.ai/api/v1/image/background-remove", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ image: bytes.toString("base64") }),
      signal: req.signal,
    });
    const result = await readVeniceImages(response, "background-remove");
    if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
    const { bytes: output, contentType } = result.images[0];
    return new Response(new Uint8Array(output), {
      headers: { "Content-Type": contentType, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    await reportFailure("venice", "background-remove", error);
    return Response.json({ error: "Background removal failed. Please try again." }, { status: 502 });
  }
}
