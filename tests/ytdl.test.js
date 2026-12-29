"use strict";
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const ytdl = require("../");

const LINK = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
const FILE = "https://files.example/video.mp4";
const BYTES = Buffer.from("0123456789".repeat(100));
const DONE = {
  success: true,
  credits_used: 3,
  data: { status: "done", download_url: FILE, title: "Big Buck Bunny", quality: "720p", duration_seconds: 635 },
};

let asked;
/** Stands in for the API and the file's server: `answers` are the API's, one a call; `file` serves the bytes. */
const world = (answers, file) => {
  asked = [];
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith("https://suprsonic.ai/")) {
      asked.push({ path: String(url).split("/v1/video/")[1], body: JSON.parse(init.body), headers: init.headers });
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      if (answer instanceof Response) return answer;
      return Response.json(answer);
    }
    if (file) return file(init);
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(init.headers?.Range || "") || [];
    const part = BYTES.subarray(Number(from || 0), to ? Number(to) + 1 : undefined);
    return new Response(part, { headers: { "content-length": String(part.length) } });
  };
};

const all = async (stream) => Buffer.concat(await stream.toArray());

beforeEach(() => {
  process.env.SUPRSONIC_API_KEY = "omk_test";
  ytdl.first(null);
});

test("ytdl(url) is a stream of the file, with ytdl-core's events", async () => {
  world([DONE]);
  const stream = ytdl(LINK);
  const seen = {};
  stream.on("info", (info, format) => (seen.info = [info.videoDetails.title, info.videoDetails.videoId, format.itag, format.qualityLabel]));
  stream.on("response", (response) => (seen.length = response.headers["content-length"]));
  stream.on("progress", (_, downloaded, total) => (seen.progress = [downloaded, total]));
  assert.deepEqual(await all(stream), BYTES);
  assert.deepEqual(seen, { info: ["Big Buck Bunny", "aqz-KE-bpKQ", 22, "720p"], length: "1000", progress: [1000, 1000] });
  assert.equal(stream.credits, 3);
  assert.deepEqual(asked[0].body, { url: LINK, format: "mp4", quality: "720" });
  assert.equal(asked[0].headers.Authorization, "Bearer omk_test");
});

test("filter and quality choose what is asked for", async () => {
  const wants = [
    [undefined, "mp4", "720"],
    [{ filter: "audioandvideo" }, "mp4", "720"],
    [{ quality: "highest" }, "mp4", "1080"],
    [{ quality: "highestvideo", filter: "videoonly" }, "mp4", "1080"],
    [{ quality: "lowestvideo" }, "mp4", "360"],
    [{ filter: "audioonly" }, "m4a"],
    [{ quality: "highestaudio" }, "m4a"],
    [{ quality: "lowest" }, "m4a"],
    [{ quality: 18 }, "mp4", "360"],
    [{ quality: "137" }, "mp4", "1080"],
    [{ quality: [999, 140] }, "m4a"],
    [{ filter: (format) => format.container === "mp4" && format.height === 480 && format.hasAudio }, "mp4", "480"],
  ];
  for (const [options, format, quality] of wants) {
    world([DONE]);
    await all(ytdl(LINK, options));
    assert.deepEqual(asked[0].body, { url: LINK, format, ...(quality ? { quality } : {}) }, JSON.stringify(options));
  }
});

test("a choice that fits no file is an error, before anything is asked for", async () => {
  world([DONE]);
  await assert.rejects(all(ytdl(LINK, { quality: 999 })), /No such format found: 999/);
  await assert.rejects(all(ytdl(LINK, { begin: "1m" })), /begin/);
  await assert.rejects(all(ytdl("https://www.youtube.com/watch?v=short")), /does not match expected format/);
  assert.equal(asked.length, 0);
});

test("a long video is asked for again by its job until it is ready", async () => {
  world([{ success: true, data: { status: "processing", job_id: "vdl_1", retry_after_seconds: 0.01 } }, DONE]);
  assert.deepEqual(await all(ytdl(LINK)), BYTES);
  assert.deepEqual(asked.map((a) => a.body), [{ url: LINK, format: "mp4", quality: "720" }, { job_id: "vdl_1" }]);
});

const pending = { success: true, credits_used: 0, data: { status: "processing", job_id: "vdl_1", retry_after_seconds: 20 } };
const ready = { ...DONE, data: { ...DONE.data, job_id: "vdl_1" } };
const refill = "https://suprsonic.ai/refill";
const low = { "X-Credits-Remaining": "0", "X-Suprsonic-Topup-Url": refill };

test("short workers can hand off an audio job, pause on 402 and collect the same file", async () => {
  world([pending, pending, Response.json({ success: false, error: {
    status: 402, detail: "Out of credits.", payment_url: refill,
  } }, { status: 402 }), Response.json({ ...ready, credits_used: 2 }, { headers: low })]);
  const first = await ytdl.startJob(LINK, { filter: "audioonly", idempotencyKey: "track-7" });
  assert.equal(asked.length, 1);
  assert.equal(first.status, "processing");
  assert.equal(first.credits, 0);
  assert.equal(first.retryAfterSeconds, 20);
  const second = await ytdl.checkJob(first.jobId);
  assert.equal(second.status, "processing");
  await assert.rejects(ytdl.checkJob(first.jobId), (error) => {
    assert.equal(error.statusCode, 402);
    assert.equal(error.paymentUrl, refill);
    assert.equal(error.jobId, first.jobId);
    assert.ok(!JSON.stringify(error).includes(refill) && !error.message.includes(refill));
    return true;
  });
  const last = await ytdl.checkJob(first.jobId);
  assert.equal(last.credits, 2);
  assert.equal(last.creditsRemaining, 0);
  assert.equal(last.topUpUrl, refill);
  assert.ok(!JSON.stringify(last).includes(refill));
  assert.equal(last.downloadUrl, FILE);
  assert.equal(asked[0].headers["Idempotency-Key"], "track-7");
  assert.deepEqual(asked[0].body, { url: LINK, format: "m4a", background: true });
  assert.equal(asked.length, 4);
  for (const step of asked.slice(1)) {
    assert.deepEqual(step.body, { job_id: "vdl_1", background: true });
    assert.ok(!step.headers["Idempotency-Key"]);
  }
});

test("a completed start and replay count only the original debit", async () => {
  world([ready, Response.json(ready, { headers: { "Idempotent-Replayed": "true" } })]);
  const options = { quality: 18, idempotencyKey: "example" };
  assert.equal((await ytdl.startJob(LINK, options)).credits, 3);
  assert.equal((await ytdl.startJob(LINK, options)).credits, 0);
  assert.deepEqual(asked[0].body, { url: LINK, format: "mp4", quality: "360", background: true });
});

test("a short request leaves retries to the worker and rejects invalid jobs", async () => {
  world([new Error("offline"), { success: false, error: { status: 429, retry_after_seconds: 12 } },
    DONE, pending, { success: true, data: { status: "processing", job_id: "vdl_1" } }]);
  await assert.rejects(ytdl.checkJob("  "), TypeError);
  await assert.rejects(ytdl.startJob(LINK), { code: "UNREACHABLE" });
  await assert.rejects(ytdl.checkJob("vdl_1"), { statusCode: 429, retryAfterSeconds: 12 });
  await assert.rejects(ytdl.startJob(LINK), /incomplete job/);
  await assert.rejects(ytdl.checkJob("vdl_2"), /incomplete job/);
  await assert.rejects(ytdl.checkJob("vdl_1"), /incomplete job/);
  assert.equal(asked.length, 5);
});

test("the stream has the account balance and private refill link by its info event", async () => {
  world([Response.json(ready, { headers: low })]);
  const stream = ytdl(LINK);
  let seen;
  stream.on("info", () => { seen = [stream.creditsRemaining, stream.topUpUrl]; });
  await all(stream);
  assert.deepEqual(seen, [0, refill]);
});

test("the API's refusal is the stream's error, with where to buy credits", async () => {
  const payment_url = "https://suprsonic.ai/plans";
  world([{ success: false, error: { status: 402, detail: "Out of credits.", payment_url } }]);
  await assert.rejects(all(ytdl(LINK)), { code: "NOT_DELIVERED", statusCode: 402, paymentUrl: payment_url, message: `Out of credits. ${payment_url}` });
  delete process.env.SUPRSONIC_API_KEY;
  await assert.rejects(all(ytdl(LINK)), { code: "NO_KEY" });
  world([DONE]);
  await all(ytdl(LINK, { suprsonic: { apiKey: "omk_other" } }));
  assert.equal(asked[0].headers.Authorization, "Bearer omk_other");
});

test("a connection that breaks goes on from where it stopped", async () => {
  let calls = 0;
  world([DONE], ({ headers }) => {
    const from = Number(/bytes=(\d+)-/.exec(headers.Range || "")?.[1] || 0);
    const rest = BYTES.subarray(from);
    const cut = calls++ === 0;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(cut ? rest.subarray(0, 300) : rest);
        controller.close();
      },
    });
    return new Response(body, { headers: { "content-length": String(rest.length) } });
  });
  assert.deepEqual(await all(ytdl(LINK)), BYTES);
  assert.equal(calls, 2);
});

test("range asks for a part of the file", async () => {
  world([DONE]);
  assert.deepEqual(await all(ytdl(LINK, { range: { start: 10, end: 19 } })), BYTES.subarray(10, 20));
});

test("closing the stream ends the download", async () => {
  world([{ success: true, data: { status: "processing", job_id: "vdl_1", retry_after_seconds: 30 } }]);
  const stream = ytdl(LINK);
  setTimeout(() => stream.destroy(), 20);
  await new Promise((resolve) => stream.once("close", resolve));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(asked.length, 1);
});

test("getInfo lists what the video has, and downloadFromInfo takes one of them", async () => {
  world([{ success: true, credits_used: 1, data: { title: "T", duration_seconds: 19.4, uploader: "jawed", formats: [{ quality: "480p" }, { quality: "360p" }] } }, DONE]);
  const info = await ytdl.getInfo("aqz-KE-bpKQ");
  assert.equal(info.videoDetails.lengthSeconds, "19");
  assert.equal(info.videoDetails.author.name, "jawed");
  assert.deepEqual(info.formats.map((f) => f.itag), [59, 18, 135, 134, 140]);
  const format = ytdl.chooseFormat(info.formats, { quality: "highest" });
  assert.deepEqual(await all(ytdl.downloadFromInfo(info, { format })), BYTES);
  assert.deepEqual(asked.map((a) => [a.path, a.body.quality]), [["info", undefined], ["download", "480"]]);
});

test("links of other sites go through as they are", async () => {
  world([DONE]);
  const tiktok = "https://www.tiktok.com/@scout2015/video/6718335390845095173";
  await all(ytdl(tiktok));
  assert.equal(asked[0].body.url, tiktok);
  assert.equal(ytdl.validateURL(tiktok), false);
  assert.equal(ytdl.validateURL("https://youtu.be/aqz-KE-bpKQ?t=3"), true);
  assert.equal(ytdl.getVideoID("https://www.youtube.com/shorts/aqz-KE-bpKQ"), "aqz-KE-bpKQ");
  assert.throws(() => ytdl.getVideoID("https://example.com"), /Not a YouTube domain/);
});

const native = (formats, fields = {}) => ({
  async getInfo() {
    if (fields.code) throw Object.assign(new Error(fields.code), { code: fields.code });
    return { videoDetails: { id: "aqz-KE-bpKQ", url: LINK, title: "From YouTube" }, formats };
  },
  download: (_, { format }) => Readable.from(fields.breaks ? (async function* () { throw new Error("403"); })() : [Buffer.from(`itag ${format.itag}`)]),
});
const FULL = { itag: 18, hasVideo: true, hasAudio: true, height: 360 };
const SILENT = { itag: 137, hasVideo: true, hasAudio: false, height: 1080 };

test("version 5 of @distube/ytdl-core is asked first, and what YouTube refuses comes through Suprsonic", async () => {
  world([DONE]);
  ytdl.first(native([SILENT, FULL]));
  const stream = ytdl(LINK);
  let told;
  stream.on("info", (info, format) => (told = [info.videoDetails.title, info.videoDetails.videoId, format.itag]));
  assert.equal(String(await all(stream)), "itag 18");
  assert.deepEqual(told, ["From YouTube", "aqz-KE-bpKQ", 18]);
  assert.equal(String(await all(ytdl(LINK, { quality: "highestvideo" }))), "itag 137");
  assert.equal(asked.length, 0);

  for (const refused of [native([], { code: "BOT_CHECK" }), native([], { code: "NOT_FOUND" }), native([FULL], { breaks: true }), native([SILENT])]) {
    world([DONE]);
    ytdl.first(refused);
    assert.deepEqual(await all(ytdl(LINK)), BYTES);
    assert.equal(asked.length, 1);
  }

  world([DONE]);
  ytdl.first(native([], { code: "PRIVATE" }));
  await assert.rejects(all(ytdl(LINK)), { code: "PRIVATE" });
  assert.equal(asked.length, 0);
});
