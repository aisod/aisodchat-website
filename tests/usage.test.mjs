import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import sharp from "sharp";

// Run the actual route handlers using Node's TypeScript support and fake transports.
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return { shortCircuit: true, url: new URL(`../${name.slice(2)}.ts`, import.meta.url).href };
    if (name.startsWith("./") && context.parentURL?.includes("/lib/") && context.parentURL.endsWith(".ts")) {
      return next(`${name}.ts`, context);
    }
    return next(name === "next/server" ? "next/server.js" : name, context);
  },
});

Object.assign(process.env, {
  NODE_ENV: "test", SUPABASE_URL: "https://db.test", SUPABASE_SECRET_KEY: "fake",
  VENICE_API_KEY: "fake", STRIPE_SECRET_KEY: "fake", STRIPE_PRO_PRICE_ID: "price_pro",
  NEXT_PUBLIC_APP_URL: "https://app.test", SENTRY_DSN: "",
});

const account = { id: "47c28be9-2630-496f-8a8c-d993dae454dc", email: "test@example.com", app_metadata: {}, user_metadata: { plan: "Pro" } };
const calls = [];
let reserve = 1;
let subscriptions = [];
let imageTool = false;
let toolShouldBlock = true;
const pixel = (level) => sharp({
  create: { width: 9, height: 16, channels: 3, background: { r: level, g: level, b: level } },
});
const black = await pixel(0).webp({ lossless: true }).toBuffer();
const dark = await pixel(2).webp({ lossless: true }).toBuffer();
const edited = await pixel(130).png().toBuffer();
let imageResponse;
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init);
  const { hostname, pathname } = new URL(req.url);
  const raw = await req.text();
  const body = raw.startsWith("{") && hostname !== "errors.test" ? JSON.parse(raw) : raw;
  calls.push({ hostname, pathname, body, headers: req.headers });
  if (hostname === "db.test") {
    if (pathname === "/auth/v1/user") return Response.json(account);
    if (pathname.startsWith("/auth/v1/admin/users/")) return Response.json(account);
    if (pathname === "/rest/v1/rpc/take_ai_usage") return Response.json(reserve);
    if (pathname === "/rest/v1/ai_usage") return Response.json([{ metric: "voice", used: 2 }]);
  }
  if (hostname === "api.stripe.com") {
    if (pathname === "/v1/subscriptions") return Response.json({ data: subscriptions });
    if (pathname === "/v1/customers") return Response.json({ id: "cus_test" });
    if (pathname === "/v1/checkout/sessions" && req.method === "GET") return Response.json({ data: [] });
    if (pathname === "/v1/checkout/sessions") return Response.json({ url: "https://checkout.stripe.com/test" });
    if (pathname === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.com/test" });
  }
  if (hostname === "api.venice.ai") {
    if (pathname.includes("/image/") && imageResponse) return imageResponse();
    if (pathname.endsWith("/image/generate")) return Response.json({ images: Array(body.variants).fill(dark.toString("base64")) });
    if (pathname.endsWith("/image/edit")) return new Response(edited, { headers: { "content-type": "image/png" } });
    if (pathname.endsWith("/chat/completions")) {
      if (imageTool) {
        if (toolShouldBlock) reserve = -1;
        const delta = { tool_calls: [{ index: 0, function: { name: "generate_image", arguments: '{"prompt":"red apple"}' } }] };
        return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
      }
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "ok" } }] })}\n\n`);
    }
  }
  if (hostname === "errors.test") return new Response("");
  throw new Error("Unexpected call " + pathname);
};

const chat = await import("../app/api/chat/route.ts");
const title = await import("../app/api/title/route.ts");
const rewrite = await import("../app/api/rewrite/route.ts");
const tts = await import("../app/api/tts/route.ts");
const upscale = await import("../app/api/upscale/route.ts");
const removeBg = await import("../app/api/remove-background/route.ts");
const billing = await import("../app/api/billing/route.ts");
const errors = await import("../app/api/errors/route.ts");
const { reportFailure } = await import("../lib/monitoring.ts");
const request = (body) => new Request("https://app.test/", {
  method: body ? "POST" : "GET", headers: { authorization: "Bearer test" },
  body: body && JSON.stringify(body),
});
const charge = () => calls.findLast((call) => call.pathname.endsWith("/take_ai_usage")).body;

test("no paid API accepts unauthenticated requests", async () => {
  for (const route of [chat, title, rewrite, tts, upscale, removeBg, billing]) {
    assert.equal((await route.POST(new Request("https://app.test"))).status, 401);
  }
  assert.equal((await billing.GET(new Request("https://app.test"))).status, 401);
  assert.equal(calls.length, 0);
});

test("four variants cost four, edits cost one, client-supplied Pro is ignored", async () => {
  const data = { prompt: "test", forceImageMode: true, imageOptions: { count: 99 }, plan: "Pro" };
  const res = await chat.POST(request(data));
  assert.match(await res.text(), /image_done/);
  assert.deepEqual(charge(), { p_user: account.id, p_metric: "images", p_units: 4, p_limit: 4 });
  assert.equal(calls.at(-1).body.variants, 4);
  const edit = await chat.POST(request({ ...data, attachedImageDataUrl: "data:image/png;base64,AAAA" }));
  assert.match(await edit.text(), /image_done/);
  assert.equal(charge().p_units, 1);
});

test("quotas block provider calls on every path, including private chat", async () => {
  reserve = -1;
  calls.length = 0;
  for (const [route, body, metric] of [
    [chat, { prompt: "test", isPrivate: true }, "messages"],
    [chat, { prompt: "test", forceImageMode: true }, "images"],
    [upscale, { image: "data:image/png;base64,AAAA" }, "images"],
    [tts, { text: "test" }, "voice"],
    [title, { user: "test" }, "titles"],
    [rewrite, { text: "test", instruction: "expand" }, "messages"],
  ]) {
    const response = await route.POST(request(body));
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("Retry-After")) > 0);
    assert.equal(charge().p_metric, metric);
  }
  reserve = null;
  assert.equal((await chat.POST(request({ prompt: "test" }))).status, 503);
  assert.ok(!calls.some((call) => call.hostname === "api.venice.ai"));
  reserve = 1;
});

test("an image tool call inside text chat also needs an image allowance", async () => {
  calls.length = 0;
  imageTool = true;
  const res = await chat.POST(request({ prompt: "draw", imageOptions: { count: 4 } }));
  assert.match(await res.text(), /image_error.*daily|image_error.*exceed/);
  assert.equal(charge().p_units, 4);
  assert.deepEqual(calls.filter((c) => c.hostname === "api.venice.ai").map((c) => c.pathname), ["/api/v1/chat/completions"]);
  reserve = 1;
  imageTool = false;
});

test("checkout uses the server's customer, price and return URL, paid users reach the portal", async () => {
  const summary = await (await billing.GET(request())).json();
  assert.equal(summary.plan, "Free");
  assert.equal(summary.used.voice, 2);
  const checkout = await billing.POST(request({ customer: "cus_other", price: "fake" }));
  assert.equal((await checkout.json()).url, "https://checkout.stripe.com/test");
  const fields = new URLSearchParams(calls.at(-1).body);
  assert.equal(fields.get("customer"), "cus_test");
  assert.equal(fields.get("line_items[0][price]"), "price_pro");
  assert.equal(fields.get("success_url"), "https://app.test/?billing=return");
  assert.ok(calls.at(-1).headers.has("idempotency-key"));
  account.app_metadata.stripe_customer_id = "cus_test";
  for (const [status, price, plan] of [
    ["active", "price_other", "Free"], ["past_due", "price_pro", "Free"],
    ["canceled", "price_pro", "Free"], ["active", "price_pro", "Pro"],
  ]) {
    subscriptions = [{ status, items: { data: [{ price: { id: price } }] } }];
    assert.equal((await (await billing.GET(request())).json()).plan, plan);
  }
  assert.equal((await (await billing.POST(request({}))).json()).url, "https://billing.stripe.com/test");
  reserve = -1;
  await chat.POST(request({ prompt: "test" }));
  assert.equal(charge().p_limit, 300);
  process.env.STRIPE_SECRET_KEY = "";
  assert.equal((await billing.POST(request({}))).status, 503);
});

test("error reports reject arbitrary text, strip sensitive errors and collapse duplicates", async () => {
  process.env.SENTRY_DSN = "https://public@errors.test/42";
  await reportFailure("billing", "session", new TypeError("private sign-in code"));
  const last = calls.at(-1);
  assert.equal(last.pathname, "/api/42/envelope/");
  assert.doesNotMatch(last.body, /private sign-in code/);
  const report = (body) => errors.POST(new Request("https://app.test/api/errors", {
    method: "POST", body, headers: { "content-length": String(body.length) },
  }));
  assert.equal((await report("raw user content")).status, 400);
  calls.length = 0;
  assert.equal((await report("runtime.workspace.TypeError")).status, 204);
  assert.equal((await report("runtime.workspace.TypeError")).status, 204);
  assert.equal(calls.length, 1);
});

test("standard and abliterated chat and image routes pick the right Venice models", async () => {
  process.env.STRIPE_SECRET_KEY = "fake";
  reserve = 1;
  calls.length = 0;

  // Standard chat: DeepSeek V4.1 Flash (1214) with effort scaling + none when think off
  const stdRes = await chat.POST(request({ prompt: "hello", modelId: "aisod-3a", reasoningEffort: "deep", thinkEnabled: true, webEnabled: false }));
  assert.equal(stdRes.status, 200);
  await stdRes.text();
  const stdCall = calls.findLast((call) => call.hostname === "api.venice.ai" && call.pathname.endsWith("/chat/completions"));
  assert.equal(stdCall?.body?.model, "deepseek-v4-1-flash-1214");
  assert.equal(stdCall?.body?.reasoning_effort, "max");

  const fastRes = await chat.POST(request({ prompt: "hello", modelId: "aisod-3a", reasoningEffort: "balanced", thinkEnabled: false, webEnabled: false }));
  assert.equal(fastRes.status, 200);
  await fastRes.text();
  const fastCall = calls.findLast((call) => call.hostname === "api.venice.ai" && call.pathname.endsWith("/chat/completions"));
  assert.equal(fastCall?.body?.reasoning_effort, "none");

  // Abliterated chat: Abliterated Large Flash v2 (Think on vs Think off)
  const ablOffRes = await chat.POST(request({ prompt: "hello", modelId: "aisod-3a-uncensored", reasoningEffort: "balanced", thinkEnabled: false, webEnabled: false }));
  assert.equal(ablOffRes.status, 200);
  await ablOffRes.text();
  const ablOffCall = calls.findLast((call) => call.hostname === "api.venice.ai" && call.pathname.endsWith("/chat/completions"));
  assert.equal(ablOffCall?.body?.model, "abliteration-abliterated-model-large-flash-v2");
  assert.equal(ablOffCall?.body?.reasoning_effort, undefined);
  assert.equal(ablOffCall?.body?.venice_parameters?.disable_thinking, true);

  const ablOnRes = await chat.POST(request({ prompt: "hello", modelId: "aisod-3a-uncensored", reasoningEffort: "deep", thinkEnabled: true, webEnabled: false }));
  assert.equal(ablOnRes.status, 200);
  await ablOnRes.text();
  const ablOnCall = calls.findLast((call) => call.hostname === "api.venice.ai" && call.pathname.endsWith("/chat/completions"));
  assert.equal(ablOnCall?.body?.model, "abliteration-abliterated-model-large-flash-v2");
  assert.equal(ablOnCall?.body?.reasoning_effort, undefined);
  assert.equal(ablOnCall?.body?.venice_parameters?.disable_thinking, undefined);

  // Standard image generate + edit: Flux 3.1 / Flux 3.1 Edit
  const stdGenRes = await chat.POST(request({ prompt: "a cup", modelId: "aisod-3a", forceImageMode: true, imageOptions: { count: 1 } }));
  const stdGenText = await stdGenRes.text();
  assert.match(stdGenText, /"model":"flux-3-1-image"/);
  assert.equal(calls.findLast((c) => c.pathname.endsWith("/image/generate"))?.body?.model, "flux-3-1-image");

  const stdEditRes = await chat.POST(request({ prompt: "warmer", modelId: "aisod-3a", attachedImageDataUrl: "data:image/png;base64,AAAA" }));
  const stdEditText = await stdEditRes.text();
  assert.match(stdEditText, /"model":"flux-3-1-image-edit"/);
  assert.equal(calls.findLast((c) => c.pathname.endsWith("/image/edit"))?.body?.modelId, "flux-3-1-image-edit");

  // Abliterated image generate + edit: Seedream V5.5 / Seedream V5.5 Edit
  const ablGenRes = await chat.POST(request({ prompt: "a cup", modelId: "aisod-3a-uncensored", forceImageMode: true, imageOptions: { count: 1 } }));
  const ablGenText = await ablGenRes.text();
  assert.match(ablGenText, /"model":"seedream-v5-5"/);
  assert.equal(calls.findLast((c) => c.pathname.endsWith("/image/generate"))?.body?.model, "seedream-v5-5");

  const ablEditRes = await chat.POST(request({ prompt: "warmer", modelId: "aisod-3a-uncensored", attachedImageDataUrl: "data:image/png;base64,AAAA" }));
  const ablEditText = await ablEditRes.text();
  assert.match(ablEditText, /"model":"seedream-v5-5-edit"/);
  assert.equal(calls.findLast((c) => c.pathname.endsWith("/image/edit"))?.body?.modelId, "seedream-v5-5-edit");

  // Model-triggered generate_image tool also respects standard vs abliterated routing
  imageTool = true;
  toolShouldBlock = false;
  const stdToolRes = await chat.POST(request({ prompt: "draw a red apple", modelId: "aisod-3a", imageOptions: { count: 1 } }));
  assert.match(await stdToolRes.text(), /"model":"flux-3-1-image"/);
  assert.equal(calls.findLast((c) => c.pathname.endsWith("/image/generate"))?.body?.model, "flux-3-1-image");

  const ablToolRes = await chat.POST(request({ prompt: "draw a red apple", modelId: "aisod-3a-uncensored", imageOptions: { count: 1 } }));
  assert.match(await ablToolRes.text(), /"model":"seedream-v5-5"/);
  assert.equal(calls.findLast((c) => c.pathname.endsWith("/image/generate"))?.body?.model, "seedream-v5-5");
  imageTool = false;
  toolShouldBlock = true;
});

const portrait = { prompt: "portrait of a lighthouse", modelId: "aisod-3a-uncensored", forceImageMode: true };
const flagged = { "x-venice-is-content-violation": "true" };
async function imageEvents(response, body = portrait) {
  imageResponse = response;
  const start = calls.length;
  try {
    const output = await (await chat.POST(request(body))).text();
    const events = output.trim().split("\n\n").map((line) => JSON.parse(line.slice(6)));
    assert.equal(events.at(-1).type, "done");
    assert.equal(calls.slice(start).filter((call) => call.pathname.includes("/image/")).length, 1);
    return events.filter((event) => ["image_done", "image_error"].includes(event.type));
  } finally {
    imageResponse = undefined;
  }
}

test("a flagged 200 is never a successful portrait, even when the file decodes", async () => {
  for (const data of [black, dark]) {
    const events = await imageEvents(() => Response.json({ images: [data.toString("base64")] }, { headers: flagged }));
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "image_error");
    assert.match(events[0].error, /content policy/i);
    assert.equal(events[0].dataUrl, undefined);
  }
});

test("blank and broken images are removed without hiding dark scenes or valid variations", async () => {
  const b64 = black.toString("base64");
  for (const images of [[b64], [], ["AAAA"], [null, ""]]) {
    const [event] = await imageEvents(() => Response.json({ images }));
    assert.equal(event.type, "image_error");
    assert.doesNotMatch(event.error, /content policy/i);
  }
  const good = dark.toString("base64");
  const [event] = await imageEvents(() => Response.json({ images: [b64, good, "AAAA", good] }),
    { ...portrait, imageOptions: { count: 4 } });
  assert.equal(event.type, "image_done");
  assert.deepEqual(event.dataUrls, Array(2).fill("data:image/webp;base64," + good));
  assert.equal(event.dataUrl, event.dataUrls[0]);
  assert.match(event.notice, /2 of 4/);
});

test("omitted variations keep the valid results and distinguish provider policy from bad input", async () => {
  for (const response of [
    () => Response.json({ images: [dark.toString("base64")], content_policy_violation_count: 1 }),
    () => Response.json({ images: [dark.toString("base64")] }, { headers: { "x-venice-content-violation-count": "1" } }),
  ]) {
    const [event] = await imageEvents(response, { ...portrait, imageOptions: { count: 2 } });
    assert.equal(event.type, "image_done");
    assert.equal(event.dataUrls.length, 1);
    assert.match(event.notice, /1 of 2.*content policy/i);
  }
  for (const retryable of [true, false, undefined]) {
    const [event] = await imageEvents(() => Response.json({ retryable, error: "private input" }, { status: 422 }));
    assert.equal(event.type, "image_error");
    assert.equal(/content policy/i.test(event.error), retryable !== undefined);
    assert.doesNotMatch(event.error, /private input/);
  }
});

test("chat tools, edits and upscales reject flagged images before saving or streaming", async () => {
  imageTool = true;
  toolShouldBlock = false;
  try {
    const [event] = await imageEvents(() => Response.json({ images: [dark.toString("base64")] }, { headers: flagged }),
      { ...portrait, forceImageMode: false });
    assert.equal(event.type, "image_error");
    assert.match(event.error, /content policy/i);
  } finally {
    imageTool = false;
    toolShouldBlock = true;
  }
  const image = "data:image/png;base64," + edited.toString("base64");
  for (const response of [() => new Response(edited, { headers: flagged }), () => new Response(black)]) {
    const [event] = await imageEvents(response, { ...portrait, attachedImageDataUrl: image });
    assert.equal(event.type, "image_error");
    imageResponse = response;
    const start = calls.length;
    try {
      const result = await upscale.POST(request({ image }));
      assert.ok(!result.ok);
      assert.ok((await result.json()).error);
      assert.ok(!calls.slice(start).some((call) => call.pathname.startsWith("/storage/")));
    } finally {
      imageResponse = undefined;
    }
  }
});

test("remove-background validates input, enforces image quota, rejects flagged output, and returns cutout PNG", async () => {
  const cutout = await sharp({
    create: { width: 8, height: 8, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 0.5 } },
  }).png().toBuffer();
  const bgReq = (body, headers = {}) => new Request("https://app.test/api/remove-background", {
    method: "POST",
    headers: { authorization: "Bearer test", ...headers },
    body,
  });

  // Invalid format rejected before spending quota
  calls.length = 0;
  assert.equal((await removeBg.POST(bgReq("not an image"))).status, 400);
  assert.equal(calls.some((c) => c.pathname.endsWith("/take_ai_usage")), false);

  // Oversized payload rejected with 413 before spending quota
  assert.equal((await removeBg.POST(bgReq(edited, { "content-length": String(5 * 1024 * 1024) }))).status, 413);
  assert.equal(calls.some((c) => c.pathname.endsWith("/take_ai_usage")), false);

  // Quota enforcement blocks Venice call
  reserve = -1;
  const blocked = await removeBg.POST(bgReq(edited));
  assert.equal(blocked.status, 429);
  assert.equal(charge().p_metric, "images");
  assert.equal(calls.some((c) => c.hostname === "api.venice.ai"), false);
  reserve = 1;

  // Flagged Venice response rejected with 422
  imageResponse = () => new Response(cutout, { headers: flagged });
  try {
    const res = await removeBg.POST(bgReq(edited));
    assert.equal(res.status, 422);
    assert.match((await res.json()).error, /content policy/i);
  } finally {
    imageResponse = undefined;
  }

  // Valid cutout returned as image/png
  imageResponse = () => new Response(cutout, { headers: { "content-type": "image/png" } });
  try {
    const res = await removeBg.POST(bgReq(edited));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), cutout);
  } finally {
    imageResponse = undefined;
  }
});

test("upscale rejects non-chat-images storage paths", async () => {
  const res = await upscale.POST(request({ image: "https://db.test/storage/v1/object/public/other/a.png" }));
  assert.equal(res.status, 400);
});
