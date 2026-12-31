/**
 * TinyASR caption worker.
 *
 * Runs TinyASR (WebAssembly) off the main thread and keeps one shared model
 * with two independent recognition sessions: `user` (microphone) and
 * `assistant` (interviewer output). Every message is tagged with a generation
 * and a per-channel epoch so late events can be discarded by the main thread.
 *
 * Protocol (main -> worker):
 *   { type: "init", generation, wasm, vad, model, language }
 *   { type: "audio", generation, channel, epoch, samples: Float32Array }
 *   { type: "reset", generation, channel, epoch }
 *   { type: "close" }
 *
 * Protocol (worker -> main):
 *   { type: "ready", generation }
 *   { type: "events", generation, channel, epoch, events }
 *   { type: "error", generation, channel?, message }
 *
 * Vendored integration glue for the TinyASR browser build pinned in NOTICE.md.
 * Keep all TinyASR-specific code in this file and lib/captions/engine.ts.
 */

const BEAM = 1; // greedy full-context pass: fastest in wasm, same streaming quality

let x = null; // wasm exports
let modelPtr = 0;
const sessions = { user: 0, assistant: 0 };
const epochs = { user: 0, assistant: 0 };
let generation = -1;
let language = "en";

function mem() {
  return new Uint8Array(x.memory.buffer);
}

function readString(ptr) {
  if (!ptr) return "";
  const m = mem();
  let end = ptr;
  while (m[end]) end++;
  return new TextDecoder().decode(m.slice(ptr, end));
}

function putBytes(bytes) {
  const p = x.tinyasr_alloc(bytes.length);
  mem().set(bytes, p);
  return [p, bytes.length];
}

function putCString(text) {
  return putBytes(new TextEncoder().encode(text + "\0"));
}

function freePair(pair) {
  x.tinyasr_dealloc(pair[0], pair[1]);
}

function withPcm(samples, fn) {
  const p = x.tinyasr_alloc(samples.length * 4);
  new Float32Array(x.memory.buffer, p, samples.length).set(samples);
  try {
    return fn(p);
  } finally {
    x.tinyasr_dealloc(p, samples.length * 4);
  }
}

function createSession(lang) {
  const l = putCString(lang || "");
  const err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const p = x.tinyasr_session_new(
    modelPtr,
    l[0],
    x.tinyasr_clock(),
    BEAM,
    0,
    err,
    512
  );
  const message = readString(err);
  freePair(l);
  x.tinyasr_dealloc(err, 512);
  if (!p) throw new Error(message || "Could not start recognition");
  return p;
}

function freeSession(channel) {
  if (x && sessions[channel]) {
    x.tinyasr_session_free(sessions[channel]);
    sessions[channel] = 0;
  }
}

function eventsFrom(push) {
  const raw = readString(push);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

self.onmessage = async (event) => {
  const message = event.data;
  if (!message || typeof message !== "object") return;

  try {
    if (message.type === "init") {
      generation = message.generation;
      language = message.language || "en";

      const module = await WebAssembly.compile(message.wasm);
      const instance = await WebAssembly.instantiate(module, {
        env: { now: () => performance.now() / 1000 },
      });
      x = instance.exports;

      // Model and VAD are copied by tinyasr_load, so the temporary buffers
      // can be released immediately afterwards.
      const asr = putBytes(new Uint8Array(message.model));
      const vad = putBytes(new Uint8Array(message.vad));
      const err = x.tinyasr_alloc(256);
      mem()[err] = 0;
      const loaded = x.tinyasr_load(
        asr[0],
        asr[1],
        vad[0],
        vad[1],
        err,
        256
      );
      const reason = readString(err);
      freePair(asr);
      freePair(vad);
      x.tinyasr_dealloc(err, 256);
      if (!loaded) {
        throw new Error(reason || "Could not load the speech model");
      }
      modelPtr = loaded;

      // Two sessions share one model: microphone (user) and assistant output.
      epochs.user = 0;
      epochs.assistant = 0;
      sessions.user = createSession(language);
      sessions.assistant = createSession(language);

      self.postMessage({ type: "ready", generation });
      return;
    }

    if (message.type === "audio") {
      if (!x || message.generation !== generation) return;
      const channel = message.channel;
      const session = sessions[channel];
      if (!session) return;
      // Audio that belongs to an older epoch (queued before a reset) is
      // dropped before it can touch the fresh session.
      if (message.epoch !== epochs[channel]) return;
      const events = withPcm(message.samples, (p) =>
        eventsFrom(x.tinyasr_session_push(session, p, message.samples.length))
      );
      if (events.length > 0) {
        self.postMessage({
          type: "events",
          generation,
          channel,
          epoch: message.epoch,
          events,
        });
      }
      return;
    }

    if (message.type === "reset") {
      if (!x || message.generation !== generation) return;
      const channel = message.channel;
      epochs[channel] = message.epoch;
      freeSession(channel);
      try {
        sessions[channel] = createSession(language);
      } catch (error) {
        self.postMessage({
          type: "error",
          generation,
          channel,
          message: String((error && error.message) || error),
        });
      }
      return;
    }

    if (message.type === "close") {
      freeSession("user");
      freeSession("assistant");
      if (x && modelPtr) {
        x.tinyasr_free(modelPtr);
        modelPtr = 0;
      }
      generation = -1;
      self.close();
    }
  } catch (error) {
    self.postMessage({
      type: "error",
      generation,
      channel: message.channel,
      message: String((error && error.message) || error),
    });
  }
};
