/**
 * Caption audio capture worklet.
 *
 * Converts any mono/stereo source into the 16 kHz mono Float32 chunks TinyASR
 * expects, posting 40 ms (640 sample) pieces to the main thread. Uses the same
 * resampling strategy as the upstream TinyASR demo: a 3-tap average when
 * downsampling by at least 2x, linear interpolation otherwise.
 *
 * The processor produces no audible output; attach it to a zero-gain sink so
 * the browser keeps pulling audio through it.
 */
class CaptionCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.t = 0;
    this.prev = 0;
    this.prevAvg = 0;
    this.out = [];
  }

  process(inputs) {
    const input = inputs[0];
    const c = input && input[0];
    if (!c || c.length === 0) return true;

    const r = this.ratio;
    const n = c.length;
    const x = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = j > 0 ? c[j - 1] : this.prev;
      const b = c[j];
      const d = j + 1 < n ? c[j + 1] : c[j];
      x[j] = r >= 2 ? (a + b + d) / 3 : b;
    }

    let t = this.t;
    while (t < n - 1) {
      const k = Math.floor(t);
      const f = t - k;
      const a = k < 0 ? this.prevAvg : x[k];
      this.out.push(a + (x[k + 1] - a) * f);
      t += r;
    }
    this.t = t - n;
    this.prev = c[n - 1];
    this.prevAvg = x[n - 1];

    if (this.out.length >= 640) {
      const o = Float32Array.from(this.out);
      this.out = [];
      this.port.postMessage(o, [o.buffer]);
    }
    return true;
  }
}

registerProcessor("caption-capture", CaptionCaptureProcessor);
