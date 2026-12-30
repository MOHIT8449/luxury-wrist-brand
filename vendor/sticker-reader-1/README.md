Reads the printed letters of the plate sticker on the phone itself (used by plate-scan.js). Nothing is sent anywhere.

- `ort*.js / .mjs / .wasm`: onnxruntime-web 1.31.1 (MIT), from npm, source map lines removed.
- `letters.onnx`: PP-OCRv6 small text recognition (PaddleOCR, Apache 2.0) as packed in rapidocr. Its last layer was cut from
  18,710 characters to the 73 Latin letters, digits and signs in `CHARS` of plate-scan.js (21 MB -> 12 MB). No other change.
