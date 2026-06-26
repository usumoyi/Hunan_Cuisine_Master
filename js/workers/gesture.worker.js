/**
 * gesture.worker.js —— 在 Web Worker 中运行 ONNX 推理
 *
 * 主线程只负责 MediaPipe 关键点检测和图像预处理，
 * 当 16 帧缓冲满后，把 lm/img/rule 三个 Float32Array 传给 Worker。
 * Worker 内部加载 ONNX 模型并执行推理，返回 { name, confidence }。
 *
 * 这样 ONNX 的 session.run 不会阻塞主线程，游戏动画和渲染更流畅。
 */

// 在 Worker 中加载 onnxruntime-web（UMD 包，加载后 self.ort 可用）
importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/ort.min.js');

// 显式指定 wasm 文件路径（Worker 中无法自动推断当前脚本目录）
if (self.ort && self.ort.env && self.ort.env.wasm) {
  self.ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/';
}

const NUM_FRAMES = 16;
const IMAGE_SIZE = 224;

let session = null;
let ready = false;

// 收到初始化消息：加载模型
async function initModel(modelUrl) {
  try {
    // Worker 中没有 WebGL 上下文，只能用 wasm 后端
    session = await self.ort.InferenceSession.create(modelUrl, {
      executionProviders: ['wasm'],
    });
    ready = true;
    self.postMessage({ type: 'ready', ready: true });
  } catch (e) {
    self.postMessage({ type: 'error', error: '模型加载失败: ' + e.message });
  }
}

// 执行推理
async function runInfer(lmData, imgData, ruleData) {
  if (!session) return;
  try {
    const feeds = {
      lm_input: new self.ort.Tensor('float32', lmData, [1, NUM_FRAMES, 63]),
      img_input: new self.ort.Tensor('float32', imgData, [1, NUM_FRAMES, 3, IMAGE_SIZE, IMAGE_SIZE]),
      rule_input: new self.ort.Tensor('float32', ruleData, [1, NUM_FRAMES, 36]),
    };

    const out = await session.run(feeds);
    const logits = out.output.data;

    const maxLogit = Math.max(...logits);
    const exp = Array.from(logits).map((v) => Math.exp(v - maxLogit));
    const sum = exp.reduce((a, b) => a + b, 0);
    const probs = exp.map((v) => v / sum);

    let mi = 0, mp = probs[0];
    for (let i = 1; i < probs.length; i++) {
      if (probs[i] > mp) { mp = probs[i]; mi = i; }
    }

    self.postMessage({ type: 'result', index: mi, confidence: mp, probs });
  } catch (e) {
    self.postMessage({ type: 'error', error: '推理失败: ' + e.message });
  }
}

self.onmessage = (e) => {
  const { type } = e.data;
  if (type === 'init') {
    initModel(e.data.modelUrl);
  } else if (type === 'infer') {
    runInfer(e.data.lmBuf, e.data.imgBuf, e.data.ruleBuf);
  }
};
