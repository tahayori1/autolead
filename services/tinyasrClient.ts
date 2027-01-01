// Client helper for local in-browser Persian speech-to-text via tinyasr WebAssembly

let sharedWorker: Worker | null = null;

const getWorker = (): Worker => {
  if (!sharedWorker) {
    sharedWorker = new Worker("/tinyasr-worker.js");
  }
  return sharedWorker;
};

/**
 * Decodes an MP3/WAV audio Blob to 16 kHz mono Float32 PCM normalized to [-1, 1].
 */
export const decodeAudioBlobToPcm16k = async (blob: Blob): Promise<Float32Array> => {
  const arrBuf = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) throw new Error("مرورگر شما از Web Audio API پشتیبانی نمی‌کند.");

  const tmpCtx = new AudioCtx();
  try {
    const decoded = await tmpCtx.decodeAudioData(arrBuf.slice(0));
    const targetRate = 16000;
    const frameCount = Math.ceil(decoded.duration * targetRate);
    const offline = new OfflineAudioContext(1, Math.max(1, frameCount), targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const channelData = rendered.getChannelData(0);

    // Peak-normalize safely if extremely quiet or clipping
    let maxAbs = 0;
    for (let i = 0; i < channelData.length; i++) {
      const a = Math.abs(channelData[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs > 1.0) {
      const out = new Float32Array(channelData.length);
      for (let i = 0; i < channelData.length; i++) out[i] = channelData[i] / maxAbs;
      return out;
    }
    return new Float32Array(channelData);
  } finally {
    await tmpCtx.close().catch(() => {});
  }
};

export interface LocalTranscribeCallbacks {
  onStatus?: (message: string) => void;
  onDownloadProgress?: (info: { file: string; ratio: number; loaded: number; total: number }) => void;
  onProgress?: (ratio: number) => void;
  onChunk?: (text: string) => void;
}

export const transcribeAudioBlobLocally = async (
  blob: Blob,
  languageHint: "auto" | "fa" | "en" = "fa",
  callbacks: LocalTranscribeCallbacks = {}
): Promise<{ text: string; model: string; wasm: string }> => {
  callbacks.onStatus?.("در حال تبدیل فایل صوتی به فرمت 16kHz PCM...");
  const pcm = await decodeAudioBlobToPcm16k(blob);
  const worker = getWorker();
  const lang = languageHint === "en" ? "en" : "fa";

  return new Promise((resolve, reject) => {
    const handleMessage = (ev: MessageEvent) => {
      const m = ev.data || {};
      if (m.type === "status") {
        callbacks.onStatus?.(String(m.message || ""));
      } else if (m.type === "download-progress") {
        callbacks.onDownloadProgress?.({
          file: String(m.file || ""),
          ratio: Number(m.ratio || 0),
          loaded: Number(m.loaded || 0),
          total: Number(m.total || 0),
        });
      } else if (m.type === "file-progress") {
        callbacks.onProgress?.(Number(m.done || 0));
      } else if (m.type === "file-chunk") {
        callbacks.onChunk?.(String(m.text || ""));
      } else if (m.type === "file-done") {
        cleanup();
        resolve({
          text: String(m.text || ""),
          model: String(m.model || "fa.tzf.gz"),
          wasm: String(m.wasm || "tinyasr.wasm"),
        });
      } else if (m.type === "error") {
        cleanup();
        reject(new Error(String(m.error || "خطا در تبدیل محلی صدا به متن")));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || "خطا در اجرای پردازشگر محلی tinyasr"));
    };

    const cleanup = () => {
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);

    worker.postMessage({ type: "transcribe-file", pcm, lang }, [pcm.buffer]);
  });
};

// ---------- Live Microphone Dictation (beam=4, low_cpu=0) ----------

const downsampleTo16k = (input: Float32Array, inputRate: number): Float32Array => {
  if (inputRate === 16000) return input;
  const ratio = inputRate / 16000;
  const newLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)] || 0;
  }
  return out;
};

const wordsArrayToString = (words: any[]): string => {
  let out = "";
  for (const w of words) {
    const t = typeof w === "string" ? w : w?.text ?? "";
    if (!t) continue;
    if (t === "\n" || t === "\n\n") out += t;
    else if (!out || out.endsWith("\n") || out.endsWith(" ")) out += t;
    else out += " " + t;
  }
  return out;
};

export interface LiveDictationController {
  stop: () => Promise<void>;
}

export const startLocalMicDictation = async (
  languageHint: "auto" | "fa" | "en",
  callbacks: {
    onStatus?: (msg: string) => void;
    onTranscriptUpdate?: (text: string) => void;
    onError?: (err: string) => void;
  }
): Promise<LiveDictationController> => {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("مرورگر شما اجازه دسترسی به میکروفون را ندارد.");
  }

  const worker = getWorker();
  const lang = languageHint === "en" ? "en" : "fa";
  const committedParts: string[] = [];
  let pendingText = "";

  const emitCombined = () => {
    const combined = [...committedParts, pendingText]
      .filter(Boolean)
      .join(" ")
      .replace(/ *\n */g, "\n")
      .trim();
    callbacks.onTranscriptUpdate?.(combined);
  };

  const handleMessage = (ev: MessageEvent) => {
    const m = ev.data || {};
    if (m.type === "status") {
      callbacks.onStatus?.(String(m.message || ""));
    } else if (m.type === "live-events" && Array.isArray(m.events)) {
      for (const e of m.events) {
        if (e.type === "commit" && Array.isArray(e.words)) {
          const piece = wordsArrayToString(e.words);
          if (piece) committedParts.push(piece);
          pendingText = "";
        } else if ((e.type === "partial" || e.type === "draft") && Array.isArray(e.words)) {
          pendingText = wordsArrayToString(e.words);
        } else if (typeof e.text === "string" && e.text) {
          pendingText = e.text;
        }
      }
      emitCombined();
    } else if (m.type === "error") {
      callbacks.onError?.(String(m.error || "خطا در دیکته زنده"));
    }
  };

  worker.addEventListener("message", handleMessage);

  // Start worker session first (downloads model if not cached)
  await new Promise<void>((resolve, reject) => {
    const onInit = (ev: MessageEvent) => {
      const m = ev.data || {};
      if (m.type === "live-started") {
        worker.removeEventListener("message", onInit);
        resolve();
      } else if (m.type === "error") {
        worker.removeEventListener("message", onInit);
        reject(new Error(String(m.error || "خطا در شروع دیکته زنده")));
      }
    };
    worker.addEventListener("message", onInit);
    worker.postMessage({ type: "live-start", lang });
  });

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);

  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    const pcm16k = downsampleTo16k(input, ctx.sampleRate);
    worker.postMessage({ type: "live-audio", pcm: pcm16k }, [pcm16k.buffer]);
  };

  source.connect(processor);
  processor.connect(ctx.destination);
  callbacks.onStatus?.("در حال ضبط و تبدیل زنده میکروفون...");

  return {
    stop: async () => {
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
      await new Promise<void>((resolve) => {
        const onStopped = (ev: MessageEvent) => {
          if (ev.data?.type === "live-stopped" || ev.data?.type === "error") {
            worker.removeEventListener("message", onStopped);
            worker.removeEventListener("message", handleMessage);
            resolve();
          }
        };
        worker.addEventListener("message", onStopped);
        worker.postMessage({ type: "live-stop" });
      });
    },
  };
};
