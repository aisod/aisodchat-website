import sharp from "sharp";
import { reportFailure } from "./monitoring";

type Operation = "generate" | "edit" | "upscale" | "background-remove";
type ImageFile = { bytes: Buffer; contentType: string };
type ImageResult = { images: ImageFile[]; notice?: string } | { error: string; status: number };

const blocked = {
  error: "The image provider blocked this request under its content policy. Try a different prompt.",
  status: 422,
};

// Inspect the whole image. A very dark scene can still have visible detail.
async function validateImage(bytes: Buffer): Promise<ImageFile | null> {
  try {
    const image = sharp(bytes, { limitInputPixels: 8192 * 8192 });
    const { format, hasAlpha } = await image.metadata();
    if (format !== "webp" && format !== "png" && format !== "jpeg") return null;
    const { channels } = await image.stats();
    const alpha = hasAlpha ? channels.pop() : undefined;
    if (alpha?.max === 0) return null;
    if ((!alpha || alpha.min === alpha.max) && channels.every((c) => c.max === 0)) return null;
    return { bytes, contentType: `image/${format}` };
  } catch {
    return null;
  }
}

export async function readVeniceImages(
  res: Response,
  operation: Operation,
  requested = 1
): Promise<ImageResult> {
  // Venice can mark a successful HTTP response as a content violation.
  if (/^(true|1)$/i.test(res.headers.get("x-venice-is-content-violation") ?? "")) {
    await res.body?.cancel().catch(() => undefined);
    return blocked;
  }
  if (!res.ok) {
    if (res.status === 422) {
      // Input size errors also return 422, but have no policy fields.
      const details = await res.json().catch(() => null);
      if (
        operation === "upscale" ||
        typeof details?.retryable === "boolean" ||
        typeof details?.credits_refunded === "boolean" ||
        /content policy/i.test(details?.error)
      ) {
        return blocked;
      }
      return { error: "The provider couldn't process this input. Check the image size and prompt.", status: 422 };
    }
    await reportFailure("venice", operation, undefined, res.status);
    return { error: "The image request failed. Please try again.", status: 502 };
  }

  const images: ImageFile[] = [];
  let omitted = Number(res.headers.get("x-venice-content-violation-count")) > 0;
  if (operation === "generate") {
    // The omission count refers to variants already removed by the provider.
    const json = await res.json().catch(() => null);
    omitted ||= Number(json?.content_policy_violation_count) > 0;
    const variants = Array.isArray(json?.images) ? json.images.slice(0, requested) : [];
    for (const data of variants) {
      if (typeof data !== "string" || !data) continue;
      const file = await validateImage(Buffer.from(data, "base64"));
      if (file) images.push(file);
    }
  } else {
    const file = await validateImage(Buffer.from(await res.arrayBuffer()));
    if (file) images.push(file);
  }

  if (!images.length) {
    if (omitted) return blocked;
    await reportFailure("venice", "empty-image");
    return { error: "The provider returned a blank or unreadable image. Please try again.", status: 502 };
  }
  if (images.length < requested) {
    const reason = omitted ? "The provider withheld images under its content policy." : "Some images were missing or unreadable.";
    return { images, notice: `Showing ${images.length} of ${requested} images. ${reason}` };
  }
  return { images };
}
