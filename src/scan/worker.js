import * as ort from '../../vendor/ort/ort.wasm.min.mjs';

const MODEL = new URL('../../vendor/depth/depth-anything-v2-metric-indoor-small-q8.onnx', import.meta.url).href;
const MEAN = [.485, .456, .406];
const DEVIATION = [.229, .224, .225];
let session;

ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

async function readModel(onProgress) {
  const cache = await self.caches?.open('room-models-v1').catch(() => null);
  const kept = await cache?.match(MODEL);
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  const response = await fetch(MODEL);
  if (!response.ok) throw new Error(`Model download failed: ${response.status}`);
  const size = Number(response.headers.get('content-length')) || 27284935;
  const parts = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    received += value.length;
    onProgress(Math.min(1, received / size));
  }
  const blob = new Blob(parts);
  await cache?.put(MODEL, new Response(blob)).catch(() => { /* Works without the cache, only slower next time. */ });
  return new Uint8Array(await blob.arrayBuffer());
}

function load() {
  session ??= readModel(ratio => postMessage({ type: 'progress', ratio }))
    .then(bytes => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }))
    .catch(error => { session = null; throw error; });
  return session;
}

onmessage = async ({ data: { id, pixels, width, height } }) => {
  try {
    const model = await load();
    if (!pixels) {
      postMessage({ type: 'done', id });
      return;
    }
    const count = width * height;
    const input = new Float32Array(3 * count);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) input[c * count + i] = (pixels[i * 4 + c] / 255 - MEAN[c]) / DEVIATION[c];
    }
    const tensor = new ort.Tensor('float32', input, [1, 3, height, width]);
    const output = await model.run({ [model.inputNames[0]]: tensor });
    const depth = Float32Array.from(output[model.outputNames[0]].data);
    postMessage({ type: 'done', id, depth }, [depth.buffer]);
  } catch (error) {
    postMessage({ type: 'error', id, message: String(error?.message ?? error) });
  }
};
