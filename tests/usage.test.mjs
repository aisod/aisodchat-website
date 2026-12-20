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
  VENICE_API_KEY: "fake", RESEND_API_KEY: "fake", STRIPE_SECRET_KEY: "fake", STRIPE_PRO_PRICE_ID: "price_pro",
  NEXT_PUBLIC_APP_URL: "https://app.test", SENTRY_DSN: "",
});

const account = { id: "47c28be9-2630-496f-8a8c-d993dae454dc", email: "test@example.com", app_metadata: {}, user_metadata: { plan: "Pro", role: "admin" }, created_at: "2026-12-01T00:00:00Z" };
const otherAccount = { id: "11111111-2222-4333-8444-555555555555", email: "member@example.com", app_metadata: {}, user_metadata: { full_name: "Member User" }, created_at: "2026-12-01T00:00:00Z" };
let activeAccount = account;
let appConfigRow = null;
const auditRows = [];
const deletedStoragePaths = [];
const calls = [];
let reserve = 1;
let denyReset = false;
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
let chatResponse;
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init);
  const { hostname, pathname } = new URL(req.url);
  const raw = await req.text();
  const body = raw.startsWith("{") && hostname !== "errors.test" ? JSON.parse(raw) : raw;
  calls.push({ hostname, pathname, method: req.method, body, headers: req.headers });
  if (hostname === "api.resend.com") return Response.json({ id: "email" });
  if (hostname === "db.test") {
    if (pathname === "/auth/v1/admin/generate_link") {
      return Response.json({ ...account, hashed_token: "fixture", verification_type: "magiclink" });
    }
    if (pathname === "/auth/v1/user") return Response.json(activeAccount);
    if (pathname === "/auth/v1/admin/users" && req.method === "GET") {
      return Response.json({ users: [account, otherAccount] });
    }
    if (pathname.startsWith("/auth/v1/admin/users/")) {
      const targetId = pathname.split("/").pop();
      const target = targetId === otherAccount.id ? otherAccount : targetId === account.id ? account : null;
      if (!target) return Response.json({ message: "Not found" }, { status: 404 });
      if (req.method === "PUT") {
        if (body?.app_metadata) target.app_metadata = body.app_metadata;
        if (body?.ban_duration === "none") target.banned_until = null;
        else if (body?.ban_duration) target.banned_until = "2099-01-01T00:00:00Z";
      }
      return Response.json({ user: target, ...target });
    }
    if (pathname === "/rest/v1/rpc/take_ai_usage") return Response.json(reserve);
    if (pathname === "/rest/v1/ai_usage") {
      if (req.method === "DELETE" && denyReset) return Response.json({ message: "Denied" }, { status: 403 });
      if (req.method === "DELETE") return new Response(null, { status: 204 });
      return Response.json([{ user_id: account.id, day: new Date().toISOString().slice(0, 10), metric: "voice", used: 2 }]);
    }
    if (pathname === "/rest/v1/app_config") {
      if (req.method === "POST") {
        appConfigRow = body;
        return Response.json([body], { status: 201 });
      }
      if (!appConfigRow) return Response.json(null, { status: 200 });
      return Response.json(appConfigRow);
    }
    if (pathname === "/rest/v1/admin_audit_log") {
      if (req.method === "POST") {
        auditRows.unshift({ id: auditRows.length + 1, created_at: new Date().toISOString(), ...body });
        return Response.json([auditRows[0]], { status: 201 });
      }
      return Response.json(auditRows);
    }
    if (pathname === "/rest/v1/system_errors") {
      if (req.method === "POST") return Response.json([body], { status: 201 });
      return Response.json([]);
    }
    if (pathname === "/rest/v1/threads") return Response.json([{ user_id: account.id, model_id: "aisod-3a" }]);
    if (pathname === "/rest/v1/documents") return Response.json([]);
    if (pathname === "/rest/v1/profiles") return Response.json([]);
    if (pathname === "/storage/v1/object/list/chat-images") return Response.json([]);
    if (pathname === "/storage/v1/object/chat-images" && req.method === "DELETE") {
      if (Array.isArray(body?.prefixes)) deletedStoragePaths.push(...body.prefixes);
      return Response.json([]);
    }
  }
  if (hostname === "api.stripe.com") {
    if (pathname === "/v1/subscriptions") return Response.json({ data: subscriptions });
    if (pathname === "/v1/customers") return Response.json({ id: "cus_test" });
    if (pathname === "/v1/checkout/sessions" && req.method === "GET") return Response.json({ data: [] });
    if (pathname === "/v1/checkout/sessions") return Response.json({ url: "https://checkout.stripe.com/test" });
    if (pathname === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.com/test" });
  }
  if (hostname === "api.venice.ai") {
    if (pathname.endsWith("/audio/speech")) {
      return new Response("mock-mp3", { headers: { "content-type": "audio/mpeg" } });
    }
    if (pathname.includes("/image/") && imageResponse) return imageResponse();
    if (pathname.endsWith("/image/generate")) return Response.json({ images: Array(body.variants).fill(dark.toString("base64")) });
    if (pathname.endsWith("/image/edit")) return new Response(edited, { headers: { "content-type": "image/png" } });
    if (pathname.endsWith("/chat/completions")) {
      if (chatResponse) return chatResponse();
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

test("email sign-in checks the cookie, rejects wrong codes and consumes a correct code once", async () => {
  const { NextRequest } = await import("next/server.js");
  const send = await import("../app/api/auth/otp/send/route.ts");
  const verify = await import("../app/api/auth/otp/verify/route.ts");
  const email = "login@example.com";
  const sendCode = () => send.POST(new NextRequest(request({ email })));
  const response = await sendCode();
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const code = calls.findLast(c => c.hostname === "api.resend.com").body.subject.match(/\d{6}/)[0];
  assert.equal((await sendCode()).status, 429);
  const attempt = (digits, challenge = cookie) => verify.POST(new NextRequest("https://app.test", {
    method: "POST", headers: { cookie: challenge }, body: JSON.stringify({ email, code: digits }),
  }));
  assert.equal((await attempt(code, "")).status, 400);
  assert.equal((await attempt(code === "111111" ? "222222" : "111111")).status, 400);
  assert.equal((await (await attempt(code)).json()).tokenHash, "fixture");
  assert.equal((await attempt(code)).status, 400);
});

test("voice output validates input before billing and sends readable text to the selected voice", async () => {
  calls.length = 0;
  assert.equal((await tts.POST(request({ text: 42 }))).status, 400);
  assert.ok(!calls.some(c => c.pathname.endsWith("take_ai_usage")));
  const res = await tts.POST(request({ text: "**Hello**, [Alex](https://example.com)", preset: "echo", speed: 9 }));
  assert.equal(res.headers.get("content-type"), "audio/mpeg");
  assert.equal(await res.text(), "mock-mp3");
  assert.equal(charge().p_metric, "voice");
  const { input, voice, speed } = calls.at(-1).body;
  assert.deepEqual({ input, voice, speed }, { input: "Hello, Alex", voice: "eve", speed: 1.3 });
});

test("chat accepts a final event without newline and reports empty streams as errors", async () => {
  const reply = async () => (await chat.POST(request({ prompt: "hello", voiceMode: true }))).text();
  try {
    chatResponse = () => new Response('data: {"choices":[{"delta":{"content":"hi"}}]}');
    assert.match(await reply(), /"type":"delta","text":"hi"/);
    chatResponse = () => new Response("data: [DONE]\n\n");
    const empty = await reply();
    assert.match(empty, /"type":"error"/);
    assert.doesNotMatch(empty, /"type":"delta"/);
  } finally {
    chatResponse = undefined;
  }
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

const adminMe = await import("../app/api/admin/me/route.ts");
const adminOverview = await import("../app/api/admin/overview/route.ts");
const adminUsers = await import("../app/api/admin/users/route.ts");
const adminUserAction = await import("../app/api/admin/users/[id]/route.ts");
const adminConfig = await import("../app/api/admin/config/route.ts");
const adminHealth = await import("../app/api/admin/health/route.ts");
const adminShares = await import("../app/api/admin/shares/route.ts");
const adminAudit = await import("../app/api/admin/audit/route.ts");
const statusRoute = await import("../app/api/status/route.ts");
const otpSend = await import("../app/api/auth/otp/send/route.ts");
const { clearConfigCache } = await import("../lib/admin-config.ts");
const { clearAdminDataCache } = await import("../lib/admin-data.ts");
const { NextRequest } = await import("next/server");

const nextReq = (url, { method = "GET", body, token = "test" } = {}) =>
  new NextRequest(url, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

test("admin APIs enforce server-side admin auth and ignore spoofed user_metadata.role", async () => {
  process.env.ADMIN_EMAILS = "";
  account.app_metadata = {};
  activeAccount = account; // has user_metadata.role = "admin", must NOT be trusted

  // Unauthenticated -> 401
  assert.equal((await adminMe.GET(nextReq("https://app.test/api/admin/me", { token: "" }))).status, 401);
  assert.equal((await adminOverview.GET(nextReq("https://app.test/api/admin/overview", { token: "" }))).status, 401);

  // Authenticated non-admin -> me returns isAdmin:false, protected endpoints return 403
  const meRes = await adminMe.GET(nextReq("https://app.test/api/admin/me"));
  assert.equal(meRes.status, 200);
  assert.equal((await meRes.json()).isAdmin, false);

  for (const [fn, url, method] of [
    [adminOverview.GET, "https://app.test/api/admin/overview", "GET"],
    [adminUsers.GET, "https://app.test/api/admin/users", "GET"],
    [adminConfig.GET, "https://app.test/api/admin/config", "GET"],
    [adminConfig.PATCH, "https://app.test/api/admin/config", "PATCH"],
    [adminHealth.GET, "https://app.test/api/admin/health", "GET"],
    [adminShares.GET, "https://app.test/api/admin/shares", "GET"],
    [adminAudit.GET, "https://app.test/api/admin/audit", "GET"],
  ]) {
    assert.equal((await fn(nextReq(url, { method, body: method === "PATCH" ? {} : undefined }))).status, 403);
  }

  // Authorized via ADMIN_EMAILS -> 200
  process.env.ADMIN_EMAILS = "test@example.com";
  assert.equal((await (await adminMe.GET(nextReq("https://app.test/api/admin/me"))).json()).isAdmin, true);
  const ovRes = await adminOverview.GET(nextReq("https://app.test/api/admin/overview?refresh=1"));
  assert.equal(ovRes.status, 200);
  const ov = await ovRes.json();
  assert.equal(ov.kpis.totalUsers, 2);

  // Authorized via app_metadata.role = "admin" even when ADMIN_EMAILS empty
  process.env.ADMIN_EMAILS = "";
  account.app_metadata.role = "admin";
  assert.equal((await (await adminMe.GET(nextReq("https://app.test/api/admin/me"))).json()).isAdmin, true);
  assert.equal((await adminHealth.GET(nextReq("https://app.test/api/admin/health?refresh=1"))).status, 200);
});

test("admin config switches and dynamic limits enforce immediately across chat, image, otp and status", async () => {
  account.app_metadata = { role: "admin" };
  activeAccount = account;
  clearConfigCache();
  clearAdminDataCache();
  subscriptions = [];

  // Update limits, pause abliterated & images & signups, set maintenance banner
  const patchRes = await adminConfig.PATCH(
    nextReq("https://app.test/api/admin/config", {
      method: "PATCH",
      body: {
        signupsEnabled: false,
        imagesEnabled: false,
        abliteratedEnabled: false,
        maintenanceBanner: "Scheduled maintenance at 02:00 UTC.",
        limits: { Free: { messages: 55, images: 7 } },
      },
    })
  );
  assert.equal(patchRes.status, 200);
  const saved = await patchRes.json();
  assert.equal(saved.limits.Free.messages, 55);
  assert.equal(saved.limits.Free.images, 7);

  // Public /api/status exposes banner + flags
  const statusData = await (await statusRoute.GET()).json();
  assert.equal(statusData.maintenanceBanner, "Scheduled maintenance at 02:00 UTC.");
  assert.equal(statusData.imagesEnabled, false);
  assert.equal(statusData.abliteratedEnabled, false);
  assert.equal(statusData.signupsEnabled, false);

  // Billing returns updated limits
  const billData = await (await billing.GET(request())).json();
  assert.equal(billData.limits.messages, 55);
  assert.equal(billData.limits.images, 7);

  // Abliterated chat blocked with 503; standard chat still works with new limit 55
  assert.equal((await chat.POST(request({ prompt: "hi", modelId: "aisod-3a-uncensored" }))).status, 503);
  reserve = 1;
  const stdChat = await chat.POST(request({ prompt: "hi", modelId: "aisod-3a" }));
  assert.equal(stdChat.status, 200);
  await stdChat.text();
  assert.equal(charge().p_limit, 55);

  // Image mode, upscale, remove-background all blocked with 503 when imagesEnabled=false
  assert.equal((await chat.POST(request({ prompt: "cat", forceImageMode: true }))).status, 503);
  assert.equal((await upscale.POST(request({ image: "data:image/png;base64,AAAA" }))).status, 503);
  assert.equal((await removeBg.POST(new Request("https://app.test/api/remove-background", {
    method: "POST",
    headers: { authorization: "Bearer test" },
    body: edited,
  }))).status, 503);

  // New signups paused blocks unknown email with 403
  const otpBlocked = await otpSend.POST(
    nextReq("https://app.test/api/auth/otp/send", {
      method: "POST",
      token: "",
      body: { email: "brandnew@example.com" },
    })
  );
  assert.equal(otpBlocked.status, 403);

  // Restore defaults cleanly
  await adminConfig.PATCH(
    nextReq("https://app.test/api/admin/config", {
      method: "PATCH",
      body: {
        signupsEnabled: true,
        imagesEnabled: true,
        abliteratedEnabled: true,
        maintenanceBanner: "",
        limits: { Free: { messages: 30, images: 4 }, Pro: { messages: 300, images: 40 } },
      },
    })
  );
});

test("admin user actions enforce comp Pro, instant suspension, force sign-out, quota reset, share revoke and audit trail", async () => {
  account.app_metadata = { role: "admin" };
  otherAccount.app_metadata = {};
  otherAccount.banned_until = null;
  activeAccount = account;
  subscriptions = [];
  clearConfigCache();
  clearAdminDataCache();

  // Cannot self-suspend or self-force-sign-out
  assert.equal(
    (await adminUserAction.POST(
      nextReq(`https://app.test/api/admin/users/${account.id}`, { method: "POST", body: { action: "suspend", suspended: true } }),
      { params: Promise.resolve({ id: account.id }) }
    )).status,
    400
  );
  assert.equal(
    (await adminUserAction.POST(
      nextReq(`https://app.test/api/admin/users/${account.id}`, { method: "POST", body: { action: "sign_out" } }),
      { params: Promise.resolve({ id: account.id }) }
    )).status,
    400
  );

  // Grant Comp Pro (30d) to member -> immediately gets Pro limits
  const compRes = await adminUserAction.POST(
    nextReq(`https://app.test/api/admin/users/${otherAccount.id}`, { method: "POST", body: { action: "comp_pro", days: 30 } }),
    { params: Promise.resolve({ id: otherAccount.id }) }
  );
  assert.equal(compRes.status, 200);
  activeAccount = otherAccount;
  const memberBill = await (await billing.GET(request())).json();
  assert.equal(memberBill.plan, "Pro");
  assert.equal(memberBill.limits.messages, 300);

  // Force sign-out invalidates older JWT iat immediately
  activeAccount = account;
  const signOutRes = await adminUserAction.POST(
    nextReq(`https://app.test/api/admin/users/${otherAccount.id}`, { method: "POST", body: { action: "sign_out" } }),
    { params: Promise.resolve({ id: otherAccount.id }) }
  );
  assert.equal(signOutRes.status, 200);
  const oldJwt = `eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ iat: Math.floor(Date.now() / 1000) - 300 })).toString("base64url")}.sig`;
  activeAccount = otherAccount;
  assert.equal(
    (await billing.GET(new Request("https://app.test/api/billing", { headers: { authorization: `Bearer ${oldJwt}` } }))).status,
    401
  );

  // Suspend member -> immediately blocked from chat with 401
  activeAccount = account;
  const suspRes = await adminUserAction.POST(
    nextReq(`https://app.test/api/admin/users/${otherAccount.id}`, { method: "POST", body: { action: "suspend", suspended: true } }),
    { params: Promise.resolve({ id: otherAccount.id }) }
  );
  assert.equal(suspRes.status, 200);
  activeAccount = otherAccount;
  assert.equal((await chat.POST(request({ prompt: "am i blocked?" }))).status, 401);

  // Unsuspend + reset quota + revoke share
  activeAccount = account;
  assert.equal(
    (await adminUserAction.POST(
      nextReq(`https://app.test/api/admin/users/${otherAccount.id}`, { method: "POST", body: { action: "suspend", suspended: false } }),
      { params: Promise.resolve({ id: otherAccount.id }) }
    )).status,
    200
  );
  const reset = () => adminUserAction.POST(
    nextReq(`https://app.test/api/admin/users/${otherAccount.id}`, { method: "POST", body: { action: "reset_quota" } }),
    { params: Promise.resolve({ id: otherAccount.id }) }
  );
  denyReset = true;
  const previousAudits = auditRows.length;
  assert.equal((await reset()).status, 500);
  assert.equal(auditRows.length, previousAudits);
  denyReset = false;
  assert.equal((await reset()).status, 200);

  // Revoke public share link
  assert.equal(
    (await adminShares.DELETE(nextReq("https://app.test/api/admin/shares", { method: "DELETE", body: { id: "bad-id" } }))).status,
    400
  );
  const validShareId = `${otherAccount.id}.abcd1234efgh5678`;
  const delShare = await adminShares.DELETE(
    nextReq("https://app.test/api/admin/shares", { method: "DELETE", body: { id: validShareId } })
  );
  assert.equal(delShare.status, 200);
  assert.ok(deletedStoragePaths.includes(`${otherAccount.id}/shares/abcd1234efgh5678.json`));

  // Audit log recorded every action
  const auditRes = await adminAudit.GET(nextReq("https://app.test/api/admin/audit"));
  assert.equal(auditRes.status, 200);
  const audit = await auditRes.json();
  const actions = audit.entries.map((e) => e.action);
  for (const expected of ["comp_pro", "force_sign_out", "suspend_user", "unsuspend_user", "reset_quota", "revoke_share"]) {
    assert.ok(actions.includes(expected), `Expected audit action ${expected}`);
  }
});
