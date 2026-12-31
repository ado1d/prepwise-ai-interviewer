# TinyASR vendored assets

Live captions run entirely in the browser using the TinyASR WebAssembly build.
No audio leaves the device for captioning.

- Upstream project: https://github.com/dkaraush/tinyasr
- Pinned commit: `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (2026-12-29)
- License: Apache License 2.0 (see `LICENSE` in this directory)

## Files and SHA-256 checksums

| File | Source (upstream commit) | SHA-256 |
|------|--------------------------|---------|
| `tinyasr.wasm` | `web/tinyasr.wasm` | `feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7` |
| `tinyasr-relaxed.wasm` | `web/tinyasr-relaxed.wasm` | `02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d` |
| `silero_vad.onnx.gz` | `models/silero_vad.onnx.gz` | `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13` |
| `models/en-ru-uk.tzf.gz` | `models/en-ru-uk.tzf.gz` | `5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53` |
| `models/en-es-it-pt.tzf.gz` | `models/en-es-it-pt.tzf.gz` | `7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20` |
| `models/fr-de.tzf.gz` | `models/fr-de.tzf.gz` | `bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226` |

Models are stored gzip-compressed and decompressed in the browser with
`DecompressionStream`. Each model covers one or more languages:

- `en-ru-uk.tzf.gz` — English, Russian, Ukrainian (~33.4 MB)
- `en-es-it-pt.tzf.gz` — Spanish, Italian, Portuguese (~32.2 MB)
- `fr-de.tzf.gz` — French, German (~32.3 MB)

Language-to-model mapping lives in `lib/captions/languages.ts`. To add a
language, download the matching `.tzf.gz` from the pinned upstream commit,
verify its checksum here, place it in `models/`, and add an entry to the
language table.

## Modifications

`caption-worker.js` and `caption-worklet.js` are original integration glue
written for this app based on the upstream demo's API usage (two recognition
sessions sharing one model, generation/epoch tagging, and a reusable capture
worklet). The upstream demo page is not loaded at runtime.
