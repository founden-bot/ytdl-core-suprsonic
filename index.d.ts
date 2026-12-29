import { Readable } from "node:stream";

declare namespace ytdl {
  type Filter =
    | "audioandvideo"
    | "videoandaudio"
    | "video"
    | "videoonly"
    | "audio"
    | "audioonly"
    | ((format: videoFormat) => boolean);

  type Quality = "lowest" | "highest" | "highestaudio" | "lowestaudio" | "highestvideo" | "lowestvideo";

  interface SuprsonicOptions {
    /** The key, when it is not in SUPRSONIC_API_KEY. */
    apiKey?: string;
    /** Leaves out the instance given to `ytdl.first()` for this call. */
    only?: boolean;
  }

  interface getInfoOptions {
    suprsonic?: SuprsonicOptions;
    /** Accepted so that existing code runs, and not used: the request to YouTube does not leave from your machine. */
    agent?: unknown;
    requestOptions?: unknown;
    lang?: string;
    playerClients?: string[];
  }

  interface chooseFormatOptions {
    /** 720p when left out, the best up to 1080p with "highest"; an itag, or itags tried in order. */
    quality?: Quality | (string & {}) | number | string[] | number[];
    filter?: Filter;
    format?: videoFormat;
  }

  interface downloadOptions extends getInfoOptions, chooseFormatOptions {
    range?: { start?: number; end?: number };
    highWaterMark?: number;
    dlChunkSize?: number;
    liveBuffer?: number;
    IPv6Block?: string;
  }

  interface videoFormat {
    itag: number;
    url: string;
    mimeType?: string;
    container: string;
    codecs: string;
    videoCodec?: string | null;
    audioCodec?: string | null;
    quality?: string;
    qualityLabel?: string | null;
    height?: number;
    width?: number;
    bitrate?: number;
    audioBitrate?: number | null;
    audioQuality?: string;
    contentLength?: string;
    hasVideo: boolean;
    hasAudio: boolean;
    isLive: boolean;
    isHLS: boolean;
    isDashMPD: boolean;
  }

  interface VideoDetails {
    videoId: string;
    title: string;
    lengthSeconds: string;
    viewCount: string;
    author: { name: string };
    ownerChannelName: string;
    publishDate: string;
    uploadDate: string;
    video_url: string;
    thumbnails: { url: string; width?: number; height?: number }[];
    isLiveContent: boolean;
    isPrivate: boolean;
  }

  interface videoInfo {
    videoDetails: VideoDetails;
    formats: videoFormat[];
    related_videos: unknown[];
    full: boolean;
  }

  /** What an error carries besides its message. */
  interface YtdlSuprsonicError extends Error {
    code?: "NO_KEY" | "NOT_DELIVERED" | "NOT_READY" | "UNREACHABLE" | (string & {});
    statusCode?: number;
    /** Where credits are bought, when they ran out. */
    paymentUrl?: string;
    /** A check can be resumed with this ID after topping up. */
    jobId?: string;
    retryAfterSeconds?: number;
  }

  interface Balance {
    /** The balance after a debit, if reported by the API. */
    creditsRemaining?: number;
    /** A private checkout link when credits run low. Not included in JSON. */
    readonly topUpUrl?: string;
  }

  interface Stream extends Readable, Balance {
    /** What the file cost, known from its "info" event on; undefined when YouTube gave it itself. */
    credits?: number;
    on(event: "info", listener: (info: videoInfo, format: videoFormat) => void): this;
    on(event: "progress", listener: (chunkLength: number, downloaded: number, total: number) => void): this;
    on(event: "response", listener: (response: { statusCode: number; headers: Record<string, string> }) => void): this;
    on(event: "error", listener: (error: YtdlSuprsonicError) => void): this;
    on(event: string | symbol, listener: (...args: any[]) => void): this;
  }

  interface JobOptions {
    suprsonic?: Pick<SuprsonicOptions, "apiKey">;
    signal?: AbortSignal;
  }

  interface StartOptions extends JobOptions, chooseFormatOptions {
    /** Reuse only for the same start request, e.g. after losing the first response. */
    idempotencyKey?: string;
  }

  type Job = Balance & { jobId: string; credits: number } & (
    | { status: "processing"; retryAfterSeconds: number }
    | { status: "done"; downloadUrl: string }
  );

  /** One short Suprsonic request, even if a native library was set with first(). */
  function startJob(link: string, options?: StartOptions): Promise<Job>;
  /** One check on the same account. No new download is started. */
  function checkJob(jobId: string, options?: JobOptions): Promise<Job>;
  function getInfo(link: string, options?: getInfoOptions): Promise<videoInfo>;
  function getBasicInfo(link: string, options?: getInfoOptions): Promise<videoInfo>;
  function downloadFromInfo(info: videoInfo, options?: downloadOptions): Stream;
  function chooseFormat(formats: videoFormat | videoFormat[], options?: chooseFormatOptions): videoFormat | never;
  function filterFormats(formats: videoFormat | videoFormat[], filter?: Filter): videoFormat[];
  function validateID(id: string): boolean;
  function validateURL(link: string): boolean;
  function getURLVideoID(link: string): string | never;
  function getVideoID(link: string): string | never;
  /** Kept so that existing code runs: cookies and proxies are not needed, and are never sent on. */
  function createAgent(...args: unknown[]): object;
  function createProxyAgent(...args: unknown[]): object;
  /** Hands over an instance of @distube/ytdl-core 5 (`new Ytdl()`), asked before Suprsonic from then on. */
  function first(instance: { getInfo: Function; download: Function } | null): typeof ytdl;
  const version: string;
}

/** A stream of the file: a YouTube link or video id, or a public TikTok, Instagram, Facebook, X or Vimeo link. */
declare function ytdl(link: string, options?: ytdl.downloadOptions): ytdl.Stream;

export = ytdl;
