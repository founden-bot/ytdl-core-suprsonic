# ytdl-core-suprsonic

The functions of [ytdl-core](https://www.npmjs.com/package/ytdl-core) and `@distube/ytdl-core` 4, working again, also on servers.

Both packages have stopped bringing YouTube's files home. Your app then shows one of these:

```
Error: Could not extract functions
Error: Failed to find any playable formats
Error: Status code: 410
Error: Sign in to confirm you're not a bot
```

Change one line, and the rest of your code stays as it is:

```diff
- const ytdl = require("ytdl-core");
+ const ytdl = require("ytdl-core-suprsonic");
```

```js
const fs = require("node:fs");
const ytdl = require("ytdl-core-suprsonic"); // or: import ytdl from "ytdl-core-suprsonic"

ytdl("https://www.youtube.com/watch?v=aqz-KE-bpKQ", { filter: "audioandvideo" })
  .pipe(fs.createWriteStream("video.mp4"));
```

The file is fetched by [Suprsonic's video download API](https://suprsonic.ai/apis/video-download?utm_source=ytdl-core&utm_medium=readme),
so it does not matter whether YouTube lets your server in. There are no cookies, no proxy and no FFmpeg to look after, and the
package has no dependencies. It runs on Node 18 and newer: a VPS, Docker, AWS Lambda, Vercel or a GitHub Action.

## Install

```bash
npm install ytdl-core-suprsonic
export SUPRSONIC_API_KEY=omk_...
```

A key comes with 25 free credits, enough for 8 videos, and needs no card:
[get a key](https://suprsonic.ai/get-api-key?utm_source=ytdl-core&utm_medium=readme).

## What works on a server

On 23 December 2026 we asked for eight public YouTube videos from four of GitHub's cloud machines, with the newest version of each
package. [The runs are public](https://github.com/founden-bot/ytdl-core-suprsonic/actions/workflows/measure.yml):

| Package | Videos that arrived, of 32 | What it said otherwise |
|---|---|---|
| `ytdl-core` 4.11.5 | 0 | Status code: 410, Could not extract functions |
| `@distube/ytdl-core` 4.16.12 | 0 | Sign in to confirm you're not a bot, Status code: 429 |
| `@distube/ytdl-core` 5.2.3 | 4 | Sign in to confirm you're not a bot |
| `youtubei.js` 18.3.0, the best of five clients | 4 | Video is login required |
| `youtube-dl-exec` 3.1.20 (yt-dlp) | 4 | Sign in to confirm you're not a bot |
| `ytdl-core-suprsonic` | 32 | |

From a home connection it is another story: version 5 of `@distube/ytdl-core` got all eight there, and the two old packages none.
**If your code only runs at home, use version 5. It is free.** Its functions are new, so your calls change, and it gives picture and
sound as two files that you join with FFmpeg: none of the eight videos had a file with both.

What each error means, and every other way that still works:
[ytdl-core not working](https://suprsonic.ai/articles/ytdl-core-not-working-nodejs-youtube-download?utm_source=ytdl-core&utm_medium=readme).

## Free where YouTube lets you in

Hand over version 5 once and it is asked first. What YouTube refuses comes through Suprsonic, in the same stream:

```js
import { Ytdl } from "@distube/ytdl-core"; // version 5, Node 22 or newer
import ytdl from "ytdl-core-suprsonic";

ytdl.first(new Ytdl());
```

## What is the same

- `ytdl(url, options)` with `quality`, `filter`, `format`, `range` and `highWaterMark`
- the events `info`, `response`, `progress` and `error`, and `stream.destroy()`
- `ytdl.getInfo`, `getBasicInfo`, `downloadFromInfo`, `chooseFormat`, `filterFormats`
- `ytdl.validateURL`, `validateID`, `getURLVideoID`, `getVideoID`
- TypeScript types

## What is different

- **One MP4 with picture and sound, up to 1080p**, where YouTube only has them apart. When you ask for `videoonly`, the file you
  get also has its sound: code that merges it with an audio file still works, and you can leave the merging out.
- **720p when you ask for nothing.** `quality: "highest"` is the best the video has, up to 1080p. Itags 18, 22 and 37 are 360p, 720p
  and 1080p MP4 files, and 140 is the sound as M4A.
- **The first bytes take longer**, about 5 to 30 seconds, because the file is made first. An hour-long video can take a few minutes.
- `getInfo` answers with the title, channel, length, views, date, thumbnail and formats, and not with YouTube's raw player answer.
- `agent`, cookies and proxies are accepted and not used. They are never sent on.
- `begin`, live streams and private videos are not supported.
- **More sites:** `ytdl()` also takes public TikTok, Instagram, Facebook, X and Vimeo links.

## What it costs

| | |
|---|---|
| A video, whatever its length (up to 12 hours and 2 GB) | 3 credits |
| Its sound only (`filter: "audioonly"`) | 2 credits |
| `getInfo` | 1 credit |
| The same file again within an hour | nothing |
| A video that does not arrive, or that version 5 got by itself | nothing |

500 credits are $9 once, and do not expire: about 166 videos. Monthly plans bring a video to about $0.03
([prices](https://suprsonic.ai/plans?utm_source=ytdl-core&utm_medium=readme)). `stream.credits` says what a file cost.

## When something goes wrong

The stream's `error` event carries a sentence you can show, and a `code`:

| `error.code` | |
|---|---|
| `NO_KEY` | No key in `SUPRSONIC_API_KEY` or in `{ suprsonic: { apiKey } }` |
| `NOT_DELIVERED` | The API's answer is in `message` and `statusCode`. Out of credits, `paymentUrl` is where to buy more. Nothing was charged. |
| `NOT_READY` | The file was not ready after 20 minutes. Ask again: it is kept for you, and charged once. |
| `UNREACHABLE` | The API could not be reached |

On a platform with a short time limit, such as a serverless function, ask for the same video again after a timeout. The work goes
on meanwhile, and you are charged once.

## Good to know

- The video's address is sent to Suprsonic, with your key. Nothing else is.
- Download only what you have the right to. The sites' own terms apply to you.
- Using yt-dlp instead? There is [a plugin](https://github.com/founden-bot/yt-dlp-suprsonic) that does the same. In Python, there is
  [pytube-suprsonic](https://github.com/founden-bot/pytube-suprsonic).
- Not affiliated with ytdl-core, DisTube or YouTube. Made by
  [Suprsonic](https://suprsonic.ai/?utm_source=ytdl-core&utm_medium=readme); questions to support@suprsonic.ai or the
  [issues](https://github.com/founden-bot/ytdl-core-suprsonic/issues).

MIT license.

## Live Browser Tools, 17 Agent Skills & Workflow Templates (Suprsonic)

Test every capability interactively in the browser or drop straight into Claude Code, Cursor, n8n, Make.com, or keyless x402 / Stripe MPP:

- **All 28 Unified APIs & Free API Key (25 credits, no card):** [suprsonic.ai/apis](https://suprsonic.ai/apis) · [suprsonic.ai/get-api-key](https://suprsonic.ai/get-api-key)
- **Live Browser Tools (CSV/JSON export, $0 on failures):** [Deep Research](https://suprsonic.ai/deep-research) · [Structured JSON Extractor](https://suprsonic.ai/json-extractor) · [File Converter (17 formats)](https://suprsonic.ai/file-converter) · [People Enrichment](https://suprsonic.ai/people-enrichment) · [Company Enrichment](https://suprsonic.ai/company-enrichment) · [Google Maps Scraper](https://suprsonic.ai/google-maps-scraper) · [Invoice OCR](https://suprsonic.ai/invoice-parser) · [Background Remover](https://suprsonic.ai/background-remover) · [Text to Speech](https://suprsonic.ai/text-to-speech) · [AI Image Generator](https://suprsonic.ai/ai-image-generator) · [Sound Effects](https://suprsonic.ai/sound-effects-generator) · [Domain Checker](https://suprsonic.ai/domain-checker)
- **17 Ready-to-Use Agent Skills (Claude Code / Cursor / Codex):** [github.com/founden-bot/suprsonic-skills](https://github.com/founden-bot/suprsonic-skills)
- **12 Importable n8n Workflow Templates & Verified Node (`n8n-nodes-suprsonic`):** [github.com/founden-bot/n8n-suprsonic-workflows](https://github.com/founden-bot/n8n-suprsonic-workflows) · [suprsonic.ai/integrations/n8n](https://suprsonic.ai/integrations/n8n)
- **20+ Interactive Hugging Face Spaces:** [huggingface.co/suprsonic](https://huggingface.co/suprsonic)
