"use strict";
/**
 * The functions of ytdl-core 4 and @distube/ytdl-core 4, with the files coming through Suprsonic (https://suprsonic.ai).
 *
 * Both packages stopped bringing YouTube's files home, on every machine, and YouTube refuses most cloud servers besides
 * ("Sign in to confirm you're not a bot"). Here `ytdl(url, options)` answers with the same kind of stream, takes the same
 * options and emits the same events, and the file is fetched by Suprsonic's API, which charges only for one that arrives.
 *
 * The key is read from SUPRSONIC_API_KEY, or from `options.suprsonic.apiKey`. Where YouTube lets your machine through,
 * hand over version 5 of @distube/ytdl-core once, `ytdl.first(new Ytdl())`: it is asked first, and costs nothing.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const { version } = require("./package.json");

const savedKey = () => {
  try {
    const root = (process.env.XDG_CONFIG_HOME || "").trim() || path.join(os.homedir(), ".config");
    return fs.readFileSync(path.join(root, "suprsonic", "key"), "utf8").trim();
  } catch {
    return "";
  }
};

const API = "https://suprsonic.ai/v1/video";
const KEY_PAGE = "https://suprsonic.ai/get-api-key?utm_source=ytdl-core&utm_medium=package";
const CREDITS = { mp4: 3, m4a: 2 };
/** How long one ask waits for a file to be made ("processing" meanwhile); a later ask goes on with the same one. */
const LONGEST_WAIT = 20 * 60_000;

// What can be chosen. The numbers are YouTube's own for these files, so code that asks for 18, 22 or 140 finds them.
const HEIGHTS = [
  [1080, "1080", 37, 137, "hd1080"],
  [720, "720", 22, 136, "hd720"],
  [480, "480", 59, 135, "large"],
  [360, "360", 18, 134, "medium"],
];
/** What is taken when neither a quality nor a format is asked for: the best file with picture and sound ytdl-core 4 found. */
const USUAL = 720;

const picture = (link, [height, ask, itag, alone, quality], hasAudio) => ({
  itag: hasAudio ? itag : alone,
  url: link,
  mimeType: hasAudio ? 'video/mp4; codecs="avc1.640028, mp4a.40.2"' : 'video/mp4; codecs="avc1.640028"',
  container: "mp4",
  codecs: hasAudio ? "avc1.640028, mp4a.40.2" : "avc1.640028",
  videoCodec: "avc1.640028",
  audioCodec: hasAudio ? "mp4a.40.2" : null,
  quality,
  qualityLabel: `${height}p`,
  height,
  audioBitrate: hasAudio ? 128 : null,
  hasVideo: true,
  hasAudio,
  isLive: false,
  isHLS: false,
  isDashMPD: false,
  suprsonic: { format: "mp4", quality: ask },
});

const sound = (link) => ({
  itag: 140,
  url: link,
  mimeType: 'audio/mp4; codecs="mp4a.40.2"',
  container: "mp4",
  codecs: "mp4a.40.2",
  videoCodec: null,
  audioCodec: "mp4a.40.2",
  quality: "tiny",
  qualityLabel: null,
  audioQuality: "AUDIO_QUALITY_MEDIUM",
  audioBitrate: 128,
  hasVideo: false,
  hasAudio: true,
  isLive: false,
  isHLS: false,
  isDashMPD: false,
  suprsonic: { format: "m4a" },
});

/** Every file that can be asked for, best first, the way ytdl-core orders them: with picture and sound, picture, sound. */
const offers = (link, tallest = Infinity) => {
  const heights = HEIGHTS.filter(([height]) => height <= tallest || height === 360);
  return [...heights.map((h) => picture(link, h, true)), ...heights.map((h) => picture(link, h, false)), sound(link)];
};

const failed = (message, fields) => Object.assign(new Error(message), fields);

// The links

const ID = /^[a-zA-Z0-9-_]{11}$/;
const WATCH = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "gaming.youtube.com"]);
const PATHS = /^https?:\/\/(youtu\.be\/|(www\.|m\.|music\.)?youtube\.com\/(embed|v|shorts|live)\/)/;

const validateID = (id) => ID.test(String(id).trim());

const getURLVideoID = (link) => {
  const parsed = new URL(link.trim());
  let id = parsed.searchParams.get("v");
  if (PATHS.test(link.trim()) && !id) {
    const parts = parsed.pathname.split("/");
    id = parsed.host === "youtu.be" ? parts[1] : parts[2];
  } else if (!WATCH.has(parsed.hostname)) {
    throw Error("Not a YouTube domain");
  }
  if (!id) throw Error(`No video id found: "${link}"`);
  id = id.substring(0, 11);
  if (!validateID(id)) throw TypeError(`Video id (${id}) does not match expected format (${ID})`);
  return id;
};

const getVideoID = (text) => {
  if (validateID(text)) return text;
  if (/^https?:\/\//.test(String(text).trim())) return getURLVideoID(text);
  throw Error(`No video id found: ${text}`);
};

const validateURL = (link) => {
  try {
    getURLVideoID(link);
    return true;
  } catch {
    return false;
  }
};

/** The address to fetch: a YouTube video by its id or link, or a public TikTok, Instagram, Facebook, X or Vimeo link. */
const address = (link) => {
  const text = String(link).trim();
  if (/^https?:\/\//.test(text) && !/(^|\.)(youtube\.com|youtu\.be)$/.test(new URL(text).hostname)) return text;
  return `https://www.youtube.com/watch?v=${getVideoID(text)}`;
};

// The choice of a file, by ytdl-core's own rules

const FILTERS = {
  videoandaudio: (f) => f.hasVideo && f.hasAudio,
  audioandvideo: (f) => f.hasVideo && f.hasAudio,
  video: (f) => f.hasVideo,
  videoonly: (f) => f.hasVideo && !f.hasAudio,
  audio: (f) => f.hasAudio,
  audioonly: (f) => f.hasAudio && !f.hasVideo,
};

const filterFormats = (formats, filter) => {
  const list = [].concat(formats);
  if (!filter) return list;
  const keeps = typeof filter === "function" ? filter : FILTERS[filter];
  if (!keeps) throw TypeError(`Given filter (${filter}) is not supported`);
  return list.filter((format) => keeps(format));
};

const chooseFormat = (formats, options = {}) => {
  if (options.format && typeof options.format === "object") return options.format;
  const list = filterFormats(formats, options.filter);
  const height = (f) => f.height || 0;
  const { quality } = options;
  let chosen;
  if (quality === undefined || quality === null || quality === "") {
    chosen = list.find((f) => f.hasVideo && height(f) <= USUAL) || list[0];
  } else if (quality === "highest") {
    chosen = list[0];
  } else if (quality === "lowest") {
    chosen = list[list.length - 1];
  } else if (quality === "highestaudio" || quality === "lowestaudio") {
    chosen = list.filter((f) => f.hasAudio).sort((a, b) => height(a) - height(b))[0];
  } else if (quality === "highestvideo" || quality === "lowestvideo") {
    const sign = quality === "highestvideo" ? -1 : 1;
    chosen = list.filter((f) => f.hasVideo).sort((a, b) => sign * (height(a) - height(b)) || a.hasAudio - b.hasAudio)[0];
  } else {
    const wanted = [].concat(quality).map(String);
    chosen = wanted.map((itag) => list.find((f) => String(f.itag) === itag)).find(Boolean);
  }
  if (!chosen) throw Error(`No such format found: ${quality ?? options.filter}`);
  return chosen;
};

// The API

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => (clearTimeout(timer), reject(signal.reason));
    const timer = setTimeout(() => (signal?.removeEventListener("abort", stop), resolve()), ms);
    signal?.addEventListener("abort", stop, { once: true });
  });

const reason = (error) => {
  const said = String(error.detail || error.title || "it gave no reason").replace(/\s+/g, " ").trim();
  if (error.payment_url) return said.includes(error.payment_url) ? said : `${said} ${error.payment_url}`;
  if (error.status === 401 || error.status === 403) return `Suprsonic refused the API key: ${said}`;
  return `Suprsonic could not deliver it, so nothing was charged: ${said}`;
};

// The link belongs to this account. Keep it out of JSON, including serialized job state and logs.
const withRefill = (value, url) => {
  if (url) Object.defineProperty(value, "topUpUrl", { value: url });
  return value;
};

/** Streams wait for a file. A background worker gets one HTTP answer, including the delay for a later check. */
const ask = async (path, body, options = {}, signal) => {
  const key = String(options.suprsonic?.apiKey || process.env.SUPRSONIC_API_KEY || savedKey()).trim();
  if (!key) {
    throw failed(
      `ytdl-core-suprsonic needs a key: run \`npx suprsonic-ai-sdk login\` or \`uvx suprsonic login\` (saves ~/.config/suprsonic/key) or set SUPRSONIC_API_KEY from ${KEY_PAGE} ` +
        `(25 free credits, ${CREDITS.mp4} a video, ${CREDITS.m4a} its sound)`,
      { code: "NO_KEY" },
    );
  }
  const short = body.background === true;
  const until = Date.now() + LONGEST_WAIT;
  for (let failures = 0; ; ) {
    let answer, response;
    try {
      response = await fetch(`${API}/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "User-Agent": `ytdl-core-suprsonic/${version}`,
          ...(short && !body.job_id && options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
        },
        body: JSON.stringify(body),
        signal,
      });
      answer = await response.json();
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (short || ++failures > 3) throw failed("Suprsonic could not be reached", { code: "UNREACHABLE", jobId: body.job_id, cause: error });
      await wait(2000 * failures, signal);
      continue;
    }
    let pause;
    if (answer.success && (short || answer.data?.status !== "processing")) {
      const replayed = response.headers.get("Idempotent-Replayed") === "true";
      const remaining = response.headers.get("X-Credits-Remaining");
      const result = { ...answer.data, credits: replayed ? 0 : answer.credits_used || 0 };
      if (remaining !== null && remaining.trim() && Number.isSafeInteger(Number(remaining))) {
        result.creditsRemaining = Number(remaining);
      }
      return withRefill(result, response.headers.get("X-Suprsonic-Topup-Url"));
    }
    if (answer.success) {
      pause = answer.data.retry_after_seconds || 20;
      if (answer.data.job_id) body = { job_id: answer.data.job_id };
    } else if (!short && answer.error?.status === 429) {
      pause = answer.error.retry_after_seconds || 60;
    } else {
      const error = answer.error || {};
      const problem = failed(short ? error.detail || error.title || "Download request failed" : reason(error), {
        code: "NOT_DELIVERED", statusCode: error.status || response.status,
        jobId: body.job_id, retryAfterSeconds: error.retry_after_seconds ?? undefined,
      });
      if (error.payment_url) Object.defineProperty(problem, "paymentUrl", { value: error.payment_url });
      throw problem;
    }
    if (Date.now() + pause * 1000 > until) {
      throw failed(
        "Suprsonic did not have the file ready in time. Ask for the same video again: it is kept for you, and charged once",
        { code: "NOT_READY" },
      );
    }
    await wait(pause * 1000, signal);
  }
};

const requestFor = (url, format) => ({
  url, ...(format.suprsonic || (format.hasVideo ? { format: "mp4", quality: "720" } : { format: "m4a" })),
});

const job = async (body, options) => {
  const result = await ask("download", { ...body, background: true }, options, options.signal);
  const { status, job_id: jobId, download_url: downloadUrl, credits, creditsRemaining } = result;
  const ready = status === "done" && typeof downloadUrl === "string" && downloadUrl;
  const pending = status === "processing" && Number.isFinite(result.retry_after_seconds) && result.retry_after_seconds > 0;
  if (typeof jobId !== "string" || !jobId || (body.job_id && jobId !== body.job_id) || !(ready || pending)) {
    throw failed("Suprsonic returned an incomplete job", { code: "NOT_DELIVERED", jobId: body.job_id });
  }
  const state = status === "processing" ? { retryAfterSeconds: result.retry_after_seconds } : { downloadUrl };
  return withRefill({ status, jobId, credits, creditsRemaining, ...state }, result.topUpUrl);
};

const details = (link, data) => {
  const id = validateURL(link) ? getURLVideoID(link) : link;
  const seconds = data.duration_seconds == null ? "" : String(Math.round(data.duration_seconds));
  return {
    videoId: id,
    title: data.title || id,
    lengthSeconds: seconds,
    viewCount: data.view_count == null ? "" : String(data.view_count),
    author: { name: data.uploader || "" },
    ownerChannelName: data.uploader || "",
    publishDate: data.upload_date || "",
    uploadDate: data.upload_date || "",
    video_url: link,
    thumbnails: data.thumbnail_url ? [{ url: data.thumbnail_url }] : [],
    isLiveContent: false,
    isPrivate: false,
  };
};

const getInfo = async (link, options = {}) => {
  const url = address(link);
  const data = await ask("info", { url }, options);
  const heights = (data.formats || []).map((f) => parseInt(f.quality, 10)).filter(Boolean);
  // A video smaller than the smallest size on offer is still delivered, at the size it has.
  return { videoDetails: details(url, data), formats: offers(url, Math.max(360, ...heights)), related_videos: [], full: true };
};

// Version 5 of @distube/ytdl-core first, where YouTube lets this machine through

let native = null;
/** Its answers that Suprsonic would not change: the video is not public, or the call itself is wrong. "Not found" is not
 * one of them: YouTube says it of every video to an address it has seen too often. */
const FINAL = new Set(["INVALID_URL", "INVALID_ARGUMENT", "PRIVATE", "MEMBERS_ONLY", "PREMIUM_ONLY", "NOT_STARTED"]);
/** Best first, by ytdl-core 4's order: picture and sound together, then picture alone, then sound alone. */
const ranked = (formats) =>
  formats
    .filter((f) => !f.isDrm && !f.isOtf)
    .sort(
      (a, b) =>
        (b.hasVideo && b.hasAudio) - (a.hasVideo && a.hasAudio) ||
        b.hasVideo - a.hasVideo ||
        (b.height || 0) - (a.height || 0) ||
        (b.bitrate || 0) - (a.bitrate || 0),
    );

/** The file as version 5 reads it, once its first bytes are there, or null when YouTube refused it. */
const fromNative = async (url, options) => {
  if (!native || options.format || !validateURL(url)) return null;
  try {
    const info = await native.getInfo(url);
    // YouTube often has no file with both any more. Unless one half was asked for, a silent video is no answer.
    const whole = !options.filter && [undefined, null, "", "highest", "lowest"].includes(options.quality);
    const format = chooseFormat(ranked([...info.formats]), whole ? { ...options, filter: "audioandvideo" } : options);
    const source = native.download(info, { format, ...(options.range ? { range: options.range } : {}) });
    const parts = source[Symbol.asyncIterator]();
    const start = await parts.next();
    if (start.done) return null;
    const { videoDetails } = info;
    return {
      info: { ...info, videoDetails: { ...videoDetails, videoId: videoDetails.id, video_url: videoDetails.url } },
      format,
      parts: (async function* () {
        yield start.value;
        yield* { [Symbol.asyncIterator]: () => parts };
      })(),
      stop: () => source.destroy(),
    };
  } catch (error) {
    if (FINAL.has(error?.code)) throw error;
    return null;
  }
};

// The stream

/** The file's bytes, asked for again from where they stopped when the connection breaks. */
async function* bytesOf(link, range, signal, opened) {
  let at = range?.start || 0;
  const last = range?.end;
  for (let breaks = 0, total; ; ) {
    try {
      const ranged = at > 0 || last !== undefined;
      const response = await fetch(link, { signal, headers: ranged ? { Range: `bytes=${at}-${last ?? ""}` } : {} });
      if (!response.ok) throw failed(`The file answered ${response.status}`, { statusCode: response.status });
      if (total === undefined) {
        const length = Number(response.headers.get("content-length")) || undefined;
        total = length && at + length;
        opened(response, length);
      }
      for await (const chunk of response.body) {
        at += chunk.length;
        breaks = 0;
        yield Buffer.from(chunk);
      }
      if (total === undefined || at >= total) return;
      throw failed("The connection closed before the end of the file");
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      if (++breaks > 4) throw error;
      await wait(500 * breaks, signal);
    }
  }
}

const start = async (stream, link, options, known) => {
  const { signal } = stream.ytdl;
  if (options.begin) throw failed("`begin` is not supported: the whole file is delivered, and ffmpeg -ss cuts it");
  const url = address(link);
  const count = (length) => {
    let downloaded = 0;
    return (chunk) => stream.emit("progress", chunk.length, (downloaded += chunk.length), length);
  };

  const own = options.suprsonic?.only ? null : await fromNative(url, options);
  if (own) {
    signal.addEventListener("abort", own.stop, { once: true });
    stream.emit("info", own.info, own.format);
    const counted = count();
    return pour(stream, own.parts, counted);
  }

  const format = chooseFormat(known?.formats || offers(url), options);
  const data = await ask("download", requestFor(url, format), options, signal);
  if (!data.download_url) throw failed("Suprsonic answered without a file", { code: "NOT_DELIVERED" });
  const height = parseInt(data.quality, 10) || undefined;
  const taken = { ...format, url: data.download_url, ...(format.hasVideo && height ? { height, qualityLabel: `${height}p` } : {}) };
  stream.credits = data.credits;
  stream.creditsRemaining = data.creditsRemaining;
  withRefill(stream, data.topUpUrl);
  stream.emit("info", known || { videoDetails: details(url, data), formats: [taken], related_videos: [], full: true }, taken);
  let counted;
  const parts = bytesOf(data.download_url, options.range, signal, (response, length) => {
    counted = count(length);
    stream.emit("response", { statusCode: response.status, headers: Object.fromEntries(response.headers) });
  });
  return pour(stream, parts, (chunk) => counted(chunk));
};

const pour = async (stream, parts, counted) => {
  for await (const chunk of parts) {
    if (stream.destroyed) return;
    counted(chunk);
    if (!stream.write(chunk)) {
      await new Promise((resolve) => {
        const go = () => (stream.off("drain", go), stream.off("close", go), resolve());
        stream.on("drain", go).on("close", go);
      });
    }
  }
  stream.end();
};

const open = (link, options, known) => {
  const stop = new AbortController();
  const stream = new PassThrough({ highWaterMark: options?.highWaterMark || 512 * 1024 });
  stream.ytdl = stop;
  stream.once("close", () => stop.abort(failed("The stream was closed", { code: "ABORT_ERR" })));
  setImmediate(() =>
    start(stream, link, options || {}, known).catch((error) => {
      if (!stream.destroyed) stream.destroy(error);
    }),
  );
  return stream;
};

const ytdl = (link, options) => open(link, options);

ytdl.startJob = async (link, options = {}) => {
  const url = address(link);
  return job(requestFor(url, chooseFormat(offers(url), options)), options);
};
ytdl.checkJob = async (jobId, options = {}) => {
  if (typeof jobId !== "string" || !jobId.trim()) throw TypeError("Pass the job ID returned by startJob");
  return job({ job_id: jobId.trim() }, options);
};
ytdl.getInfo = getInfo;
ytdl.getBasicInfo = getInfo;
ytdl.downloadFromInfo = (info, options) => open(info.videoDetails.video_url, options, info);
ytdl.chooseFormat = chooseFormat;
ytdl.filterFormats = filterFormats;
ytdl.validateID = validateID;
ytdl.validateURL = validateURL;
ytdl.getURLVideoID = getURLVideoID;
ytdl.getVideoID = getVideoID;
// Cookies and proxies are not needed: the request to YouTube does not leave from your machine. They are never sent on.
ytdl.createAgent = () => ({});
ytdl.createProxyAgent = () => ({});
ytdl.cache = { info: new Map(), watch: new Map() };
ytdl.version = version;
/** Hands over an instance of @distube/ytdl-core 5, asked before Suprsonic from then on; `ytdl.first(null)` ends it. */
ytdl.first = (instance) => {
  native = instance || null;
  return ytdl;
};
ytdl.default = ytdl;

module.exports = ytdl;
