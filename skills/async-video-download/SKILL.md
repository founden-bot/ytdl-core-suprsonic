---
name: async-video-download
description: Integrate Suprsonic video and audio downloads into a Node.js queue, agent tool or short-lived function. Use for resumable whole MP4 or M4A jobs with ytdl-core-suprsonic.
---

# Async video downloads in Node.js

Use the application's existing queue or task store to keep a job across invocations.
Use media the user has permission to save. Keep the Suprsonic API key server-side in
`SUPRSONIC_API_KEY`. A developer who needs one can [get a key here](https://suprsonic.ai/get-api-key?utm_source=async-video-download&utm_medium=agent-skill).

Use `ytdl-core-suprsonic` with `startJob` and `checkJob` (0.2.0 or later). These methods call
Suprsonic directly, even if the application has a native stream provider. A delivered MP4
uses 3 credits and M4A uses 2. Confirm that the intended workload fits the user's approved
spend before running a paid batch. For integration tests use a stub and exercise both
immediate completion and a later check.

An example for audio, where the application assigned a stable unique task ID before dispatch:

```js
const ytdl = require("ytdl-core-suprsonic");
const result = task.jobId
  ? await ytdl.checkJob(task.jobId, { signal })
  : await ytdl.startJob(task.url, { idempotencyKey: task.id, filter: "audioonly", signal });
```

Omit the filter for video. On a lost start response, repeat the same inputs and key.
Persist `result.jobId` with its owner before returning control. A repeated start can return
an earlier snapshot. Check the job with the same account to advance it.

- `processing` costs zero. Schedule the next check after `result.retryAfterSeconds`.
- `done` can arrive on the first call. Copy `result.downloadUrl` to the intended private
  destination before the file expires. Retrieve a fresh link with the same job ID within
  24 hours of completion. Record the actual `result.credits` once per response.
- For a 429, use the API's retry delay within the application's retry budget. For a 402,
  preserve the job and pause for the account owner. Resume from that state after refill.
  A purchase requires the owner's decision. Show `error.paymentUrl` or a low balance
  `result.topUpUrl` only in the owner's private interface. Keep credentials, checkout
  links and file URLs out of logs and shared chat.

See the [Node.js example and types](https://github.com/founden-bot/ytdl-core-suprsonic#download-video-or-audio-in-short-worker-requests).
