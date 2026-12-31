/**
 * Shared audio capture helper for live captions.
 *
 * Attaches the caption worklet to any Web Audio node so providers can feed
 * 16 kHz mono chunks to the caption engine without knowing anything about
 * TinyASR. Capture failures are non-fatal: the caller keeps its normal audio
 * graph and captions are simply unavailable for that channel.
 */

const WORKLET_URL = "/tinyasr/caption-worklet.js";
const WORKLET_PROCESSOR = "caption-capture";

const workletReady = new WeakMap<BaseAudioContext, Promise<void>>();

function ensureWorklet(ctx: BaseAudioContext): Promise<void> {
  if (!ctx.audioWorklet) {
    return Promise.reject(new Error("AudioWorklet is not supported"));
  }
  let pending = workletReady.get(ctx);
  if (!pending) {
    pending = ctx.audioWorklet.addModule(WORKLET_URL);
    workletReady.set(ctx, pending);
    pending.catch(() => workletReady.delete(ctx));
  }
  return pending;
}

export interface AudioCaptureHandle {
  node: AudioWorkletNode;
  disconnect(): void;
}

/**
 * Route `source` through the caption worklet and post 640-sample (40 ms)
 * 16 kHz mono chunks to `onChunk`. The worklet output is muted with a zero
 * gain so the source is never echoed; the caller remains responsible for
 * connecting `source` to its own playback destination.
 */
export async function attachAudioCapture(
  ctx: AudioContext,
  source: AudioNode,
  onChunk: (samples: Float32Array) => void
): Promise<AudioCaptureHandle | null> {
  try {
    await ensureWorklet(ctx);
    const node = new AudioWorkletNode(ctx, WORKLET_PROCESSOR, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (data instanceof Float32Array) onChunk(data);
    };

    // A zero-gain sink keeps the browser pulling audio through the worklet
    // without adding any audible output.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(node);
    node.connect(sink);
    sink.connect(ctx.destination);

    return {
      node,
      disconnect() {
        node.port.onmessage = null;
        try {
          source.disconnect(node);
        } catch {
          /* already disconnected */
        }
        try {
          node.disconnect();
        } catch {
          /* already disconnected */
        }
        try {
          sink.disconnect();
        } catch {
          /* already disconnected */
        }
      },
    };
  } catch (error) {
    console.warn("Caption audio capture unavailable:", error);
    return null;
  }
}
