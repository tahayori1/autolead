/* Local In-Browser Persian Speech-to-Text Worker (dkaraush/tinyasr WebAssembly)
 * Uses most-accurate Persian config:
 *   model: fa.tzf.gz (TZF7 Zapformer c6, ZWNJ-preserving)
 *   VAD: silero_vad.onnx.gz
 *   Paragraphs: tinypar.tpar.gz (tinyasr_set_para)
 *   beam: 4, low_cpu: 0
 *   WASM: tinyasr-relaxed.wasm with automatic fallback to tinyasr.wasm
 *   Cache: Cache API "tinyasr-models-v1"
 */

const CACHE_NAME = "tinyasr-models-v1";
const BEAM = 4;
const LOW_CPU = 0;
const CHUNK_SAMPLES = 32000; // 2s chunks at 16 kHz mono Float32 PCM

let ex = null;
let mem = null;
let modelPtr = 0;
let sessionPtr = 0;
let isReady = false;
let currentWasmName = "";

const getBytes = () => new Uint8Array(mem.buffer);

const readCString = (ptr) => {
  if (!ptr) return "";
  const u8 = getBytes();
  let end = ptr;
  while (end < u8.length && u8[end] !== 0) end++;
  return new TextDecoder().decode(u8.subarray(ptr, end));
};

const putBytes = (bytes) => {
  const ptr = ex.tinyasr_alloc(bytes.length);
  getBytes().set(bytes, ptr);
  return [ptr, bytes.length];
};

const putCString = (s) => {
  const encoded = new TextEncoder().encode(s + "\0");
  return putBytes(encoded);
};

const freePair = ([ptr, len]) => {
  if (ptr) ex.tinyasr_dealloc(ptr, len);
};

const withPcm = (arr, fn) => {
  const byteLen = arr.length * 4;
  const ptr = ex.tinyasr_alloc(byteLen);
  new Float32Array(mem.buffer, ptr, arr.length).set(arr);
  try {
    return fn(ptr);
  } finally {
    ex.tinyasr_dealloc(ptr, byteLen);
  }
};

const isGzip = (buf) => {
  if (!buf || buf.byteLength < 2) return false;
  const view = new Uint8Array(buf);
  return view[0] === 0x1f && view[1] === 0x8b;
};

const gunzipIfNeeded = async (buf) => {
  if (!isGzip(buf)) return new Uint8Array(buf);
  if (typeof DecompressionStream === "undefined") {
    throw new Error("مرورگر شما از DecompressionStream برای باز کردن مدل فشرده پشتیبانی نمی‌کند.");
  }
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  const out = await new Response(stream).arrayBuffer();
  return new Uint8Array(out);
};

const fetchCachedAsset = async (fileName, label) => {
  const url = `/api/tinyasr/models/${encodeURIComponent(fileName)}`;
  let cache = null;
  try {
    if (typeof caches !== "undefined") {
      cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        self.postMessage({ type: "status", message: `بارگذاری ${label} از حافظه مرورگر...` });
        return await cached.arrayBuffer();
      }
    }
  } catch {
    // ignore cache read failures
  }

  self.postMessage({ type: "status", message: `در حال دانلود ${label}...` });
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`خطا در دانلود ${label} (کد ${res.status})`);
  }

  const total = Number(res.headers.get("content-length") || 0);
  let buf;
  if (res.body && total > 0) {
    const reader = res.body.getReader();
    const parts = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      received += value.byteLength;
      self.postMessage({
        type: "download-progress",
        file: fileName,
        loaded: received,
        total,
        ratio: Math.min(1, received / total),
      });
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    buf = merged.buffer;
  } else {
    buf = await res.arrayBuffer();
  }

  if (cache) {
    try {
      await cache.put(
        url,
        new Response(buf.slice(0), {
          headers: { "Content-Type": res.headers.get("Content-Type") || "application/octet-stream" },
        })
      );
    } catch {
      // ignore quota errors
    }
  }
  return buf;
};

const instantiateTinyAsrWasm = async () => {
  const imports = {
    env: {
      now: () => performance.now() / 1000,
    },
  };
  const candidates = ["tinyasr-relaxed.wasm", "tinyasr.wasm"];
  let lastErr = null;
  for (const name of candidates) {
    try {
      const wasmBuf = await fetchCachedAsset(name, name);
      const compiled = await WebAssembly.compile(wasmBuf);
      const instance = await WebAssembly.instantiate(compiled, imports);
      ex = instance.exports;
      mem = ex.memory;
      currentWasmName = name;
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("راه‌اندازی موتور WebAssembly tinyasr ناموفق بود.");
};

const ensureInitialized = async () => {
  if (isReady && modelPtr) return;
  await instantiateTinyAsrWasm();

  const [asrRaw, vadRaw, paraRaw] = await Promise.all([
    fetchCachedAsset("fa.tzf.gz", "مدل فارسی fa.tzf.gz (۳۴ مگابایت)"),
    fetchCachedAsset("silero_vad.onnx.gz", "مدل تشخیص گفتار VAD"),
    fetchCachedAsset("tinypar.tpar.gz", "مدل نقطه‌گذاری و پاراگراف‌بندی").catch(() => null),
  ]);

  self.postMessage({ type: "status", message: "در حال آماده‌سازی مدل در حافظه..." });
  const asrBytes = await gunzipIfNeeded(asrRaw);
  const vadBytes = await gunzipIfNeeded(vadRaw);
  const paraBytes = paraRaw ? await gunzipIfNeeded(paraRaw) : null;

  const asrPair = putBytes(asrBytes);
  const vadPair = putBytes(vadBytes);
  const errPtr = ex.tinyasr_alloc(512);
  getBytes()[errPtr] = 0;

  modelPtr = ex.tinyasr_load(asrPair[0], asrPair[1], vadPair[0], vadPair[1], errPtr, 512);
  freePair(asrPair);
  freePair(vadPair);
  const loadErr = readCString(errPtr);
  ex.tinyasr_dealloc(errPtr, 512);

  if (!modelPtr) {
    throw new Error(loadErr || "بارگذاری مدل فارسی tinyasr ناموفق بود.");
  }

  if (paraBytes && typeof ex.tinyasr_set_para === "function") {
    const paraPair = putBytes(paraBytes);
    const paraErrPtr = ex.tinyasr_alloc(256);
    getBytes()[paraErrPtr] = 0;
    ex.tinyasr_set_para(modelPtr, paraPair[0], paraPair[1], paraErrPtr, 256);
    freePair(paraPair);
    ex.tinyasr_dealloc(paraErrPtr, 256);
  }

  isReady = true;
  self.postMessage({ type: "ready", wasm: currentWasmName, model: "fa.tzf.gz", beam: BEAM });
};

const wordsToText = (words) => {
  if (!Array.isArray(words)) return "";
  let out = "";
  for (const w of words) {
    const t = typeof w === "string" ? w : w?.text ?? "";
    if (!t) continue;
    if (t === "\n" || t === "\n\n") {
      out += t;
    } else if (!out || out.endsWith("\n") || out.endsWith(" ")) {
      out += t;
    } else {
      out += " " + t;
    }
  }
  return out;
};

const stopLiveSession = () => {
  if (!sessionPtr) return;
  try {
    const raw = readCString(ex.tinyasr_session_finish(sessionPtr));
    if (raw) {
      const ev = JSON.parse(raw);
      self.postMessage({ type: "live-events", events: ev });
    }
  } catch {
    // ignore finish parse error
  }
  ex.tinyasr_session_free(sessionPtr);
  sessionPtr = 0;
};

self.onmessage = async (ev) => {
  const m = ev.data || {};
  try {
    if (m.type === "init") {
      await ensureInitialized();
    } else if (m.type === "transcribe-file") {
      await ensureInitialized();
      stopLiveSession();

      const pcm = m.pcm instanceof Float32Array ? m.pcm : new Float32Array(m.pcm);
      const totalSec = pcm.length / 16000;
      const lang = m.lang === "en" ? "en" : "fa";

      const langPair = putCString(lang);
      const errPtr = ex.tinyasr_alloc(512);
      getBytes()[errPtr] = 0;
      const filePtr = ex.tinyasr_file_new(modelPtr, langPair[0], BEAM, errPtr, 512);
      const createErr = readCString(errPtr);
      freePair(langPair);
      ex.tinyasr_dealloc(errPtr, 512);

      if (!filePtr) {
        throw new Error(createErr || "خطا در شروع پردازش فایل صوتی");
      }

      const chunks = [];
      const drain = () => {
        while (true) {
          const ptr = ex.tinyasr_file_next(filePtr);
          if (!ptr) break;
          const raw = readCString(ptr);
          try {
            const words = JSON.parse(raw);
            const piece = wordsToText(words);
            if (piece) {
              chunks.push(piece);
              self.postMessage({
                type: "file-chunk",
                piece,
                text: chunks.join(" ").replace(/ *\n */g, "\n").trim(),
              });
            }
          } catch {
            // ignore non-json piece
          }
          const pos = typeof ex.tinyasr_file_position === "function" ? ex.tinyasr_file_position(filePtr) : 0;
          self.postMessage({
            type: "file-progress",
            done: totalSec > 0 ? Math.min(1, pos / totalSec) : 0,
          });
        }
      };

      self.postMessage({ type: "status", message: "در حال تبدیل صدا به متن با مدل محلی..." });
      for (let off = 0; off < pcm.length; off += CHUNK_SAMPLES) {
        const sub = pcm.subarray(off, Math.min(off + CHUNK_SAMPLES, pcm.length));
        withPcm(sub, (p) => ex.tinyasr_file_push(filePtr, p, sub.length));
        drain();
        self.postMessage({
          type: "file-progress",
          done: totalSec > 0 ? Math.min(0.99, (off + sub.length) / pcm.length) : 1,
        });
      }

      ex.tinyasr_file_finish(filePtr);
      drain();
      ex.tinyasr_file_free(filePtr);

      const finalText = chunks.join(" ").replace(/ *\n */g, "\n").trim();
      self.postMessage({
        type: "file-done",
        text: finalText,
        wasm: currentWasmName,
        model: "fa.tzf.gz",
      });
    } else if (m.type === "live-start") {
      await ensureInitialized();
      stopLiveSession();
      const lang = m.lang === "en" ? "en" : "fa";
      const langPair = putCString(lang);
      const errPtr = ex.tinyasr_alloc(512);
      getBytes()[errPtr] = 0;
      sessionPtr = ex.tinyasr_session_new(modelPtr, langPair[0], ex.tinyasr_clock(), BEAM, LOW_CPU, errPtr, 512);
      const createErr = readCString(errPtr);
      freePair(langPair);
      ex.tinyasr_dealloc(errPtr, 512);
      if (!sessionPtr) {
        throw new Error(createErr || "خطا در شروع دیکته زنده میکروفون");
      }
      self.postMessage({ type: "live-started" });
    } else if (m.type === "live-audio") {
      if (!sessionPtr) return;
      const frame = m.pcm instanceof Float32Array ? m.pcm : new Float32Array(m.pcm);
      const raw = readCString(withPcm(frame, (p) => ex.tinyasr_session_push(sessionPtr, p, frame.length)));
      if (raw) {
        try {
          const events = JSON.parse(raw);
          self.postMessage({ type: "live-events", events });
        } catch {
          // ignore
        }
      }
    } else if (m.type === "live-stop") {
      stopLiveSession();
      self.postMessage({ type: "live-stopped" });
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      error: String(err && err.message ? err.message : err || "خطای نامشخص در موتور محلی tinyasr"),
    });
  }
};
