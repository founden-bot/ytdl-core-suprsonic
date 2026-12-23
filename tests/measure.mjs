// What Node's YouTube libraries bring home from this machine: eight public videos, the first 200 KB of each file.
// Run by hand on cloud servers (.github/workflows/measure.yml).
import { createRequire } from "node:module";
import { appendFileSync } from "node:fs";
import { spawn } from "node:child_process";
const require = createRequire(import.meta.url);

const VIDEOS = ["jNQXAC9IVRw", "aqz-KE-bpKQ", "dQw4w9WgXcQ", "k5Z7sFwFF7Q", "UF8uR6Z6KLc", "arj7oStGLkU", "YE7VzlLtp-4", "LXb3EKWsInQ"];
const ENOUGH = 200_000;
const link = (id) => `https://www.youtube.com/watch?v=${id}`;

/** Resolves once the stream has given its first 200 KB (or ended with fewer), and rejects with what stopped it. */
const begins = async (stream) => {
  let bytes = 0;
  for await (const chunk of stream) if ((bytes += chunk.length) >= ENOUGH) break;
  if (!bytes) throw new Error("an empty file");
};

const LIBRARIES = {
  "ytdl-core": async () => {
    const ytdl = require("ytdl-core");
    return (id) => begins(ytdl(link(id), { filter: "audioandvideo" }));
  },
  "@distube/ytdl-core 4": async () => {
    const ytdl = require("distube-ytdl-core-4");
    return (id) => begins(ytdl(link(id), { filter: "audioandvideo" }));
  },
  "@distube/ytdl-core 5": async () => {
    const { Ytdl } = await import("@distube/ytdl-core");
    const yt = new Ytdl();
    return async (id) => begins(yt.download(await yt.getInfo(link(id)), {}));
  },
  ...Object.fromEntries([undefined, "ANDROID_VR", "IOS", "TV", "MWEB"].map((client) => [`youtubei.js${client ? `, client ${client}` : ""}`, async () => {
    const { Innertube, Platform } = await import("youtubei.js");
    // Its guide asks for a JavaScript runner of one's own, which reads the addresses of the files.
    Platform.shim.eval = async (data) => new Function(data.output)();
    const yt = await Innertube.create();
    return async (id) => begins(await yt.download(id, { type: "video", quality: "best", format: "any", ...(client ? { client } : {}) }));
  }])),
  "youtube-dl-exec": async () => {
    const { YOUTUBE_DL_PATH } = require("youtube-dl-exec/src/constants");
    return (id) => new Promise((resolve, reject) => {
      const child = spawn(YOUTUBE_DL_PATH, [link(id), "-f", "b/bv*", "-o", "-", "--no-warnings", "--js-runtimes", "node"]);
      let said = "";
      child.stderr.on("data", (d) => (said += d));
      begins(child.stdout).then(resolve, () => setTimeout(() => reject(new Error(said.split("\n").filter((l) => l.startsWith("ERROR")).join(" ") || "an empty file")), 500))
        .finally(() => child.kill());
    });
  },
};
if (process.env.SUPRSONIC_API_KEY) {
  LIBRARIES["ytdl-core-suprsonic"] = async () => {
    const ytdl = require("../");
    return (id) => begins(ytdl(link(id), { filter: "audioandvideo" }));
  };
}

const soon = (promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("no answer in 2 minutes")), 120_000).unref())]);
const rows = [];
process.on("uncaughtException", (e) => console.log("uncaught:", String(e.message).slice(0, 200)));
process.on("unhandledRejection", (e) => console.log("unhandled:", String(e?.message).slice(0, 200)));
for (const [name, load] of Object.entries(LIBRARIES)) {
  if (process.argv[2] && !process.argv.slice(2).includes(name)) continue;
  let answers;
  try {
    const get = await load();
    answers = await Promise.all(VIDEOS.map((id) => soon(get(id)).then(() => "arrived", (e) => String(e?.message || e).replace(/\s+/g, " ").slice(0, 160))));
  } catch (e) {
    answers = VIDEOS.map(() => `does not start: ${String(e.message).slice(0, 120)}`);
  }
  const arrived = answers.filter((a) => a === "arrived").length;
  console.log(`${arrived} of ${VIDEOS.length}  ${name}  ${JSON.stringify(Object.fromEntries(VIDEOS.map((v, i) => [v, answers[i]])))}`);
  const others = {};
  for (const a of answers) if (a !== "arrived") others[a] = (others[a] || 0) + 1;
  rows.push(`| ${name} | ${arrived} | ${Object.entries(others).map(([what, n]) => `${n}x ${what.replaceAll("|", "/")}`).join(", ")} |`);
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| Library | Arrived, of ${VIDEOS.length} | Otherwise |\n|---|---|---|\n${rows.join("\n")}\n`);
process.exit(0);
