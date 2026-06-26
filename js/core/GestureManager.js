/**
 * GestureManager —— 手势识别管理（移植自参考项目 MLGestureBridge）
 *
 * 流程：摄像头帧 → MediaPipe Hands 提取 21 个手部关键点 →
 *       规则特征(36) + 关键点(63) + 裁剪图像(3x224x224) → ONNX 模型推理 →
 *       6 分类 softmax → 稳定化 → 暴露当前/稳定手势。
 *
 * 6 种手势类别（与关卡动作一一对应）：
 *   切菜(chopping) / 搅拌(stirring) / 颠锅(tossing) / 抓取(grabbing) / 倒入(pouring) / 点击(tap)
 *
 * 依赖（由 index.html 通过 CDN <script> 全局引入，非 ES module）：
 *   window.Hands (MediaPipe)、window.Camera (camera_utils)。
 *   ONNX 推理改在 Web Worker(js/workers/gesture.worker.js) 内独立加载 onnxruntime-web 运行，
 *   不再占用主线程，避免 session.run 阻塞游戏渲染。
 *
 * 用法：
 *   const gm = new GestureManager({ modelUrl:'./model.onnx', videoEl, onState });
 *   await gm.start();                       // 申请摄像头 + 加载模型
 *   gm.stable        // 当前稳定手势中文名，如 '抓取'
 *   gm.confidence    // 当前置信度 0-1
 *   gm.ready         // 模型与摄像头是否就绪
 *
 * 设计上完全独立于游戏逻辑：只负责"看手→出手势"，由场景去消费状态。
 */

export const GESTURE_CLASSES = ['切菜', '搅拌', '颠锅', '抓取', '倒入', '点击'];

// 关卡动作(action) → 模型手势中文类别 的映射
export const ACTION_TO_GESTURE = {
  chopping: '切菜',
  stirring: '搅拌',
  tossing: '颠锅',
  grabbing: '抓取',
  pouring: '倒入',
  tap: '点击',
};

const NUM_FRAMES = 16;
const IMAGE_SIZE = 224;
const STABILITY_THRESHOLD = 3;   // 连续多少帧判同一手势才算"稳定"（降低以更跟手）
const INFER_INTERVAL = 250;      // 推理最小间隔(ms)

// 调试开关：true 时在控制台打印每次识别结果，便于定位"关卡内识别失效"
export let GESTURE_DEBUG = true;
export function setGestureDebug(v) { GESTURE_DEBUG = !!v; }

// ---------- 向量工具 ----------
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const norm = (a) => Math.sqrt(a[0]*a[0] + a[1]*a[1] + a[2]*a[2]);
const div = (a, s) => [a[0]/s, a[1]/s, a[2]/s];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class GestureManager {
  /**
   * @param {object} opts
   * @param {string} opts.modelUrl   ONNX 模型路径
   * @param {HTMLVideoElement} opts.videoEl  摄像头视频元素
   * @param {function} [opts.onState]  状态回调 ({current, stable, confidence, justChanged})
   * @param {function} [opts.onStatus] 状态文字回调 (text) —— 用于 UI 提示
   */
  constructor({ modelUrl = './model.onnx', videoEl, onState, onStatus } = {}) {
    this.modelUrl = modelUrl;
    this.videoEl = videoEl;
    this.onState = onState || (() => {});
    this.onStatus = onStatus || (() => {});

    this.ready = false;
    this.modelLoaded = false;

    // 状态
    this.current = '__none__';
    this.stable = '__none__';
    this.confidence = 0;
    this.justChanged = false;
    this.justChangedName = '';
    this.handPresent = false;

    // 缓冲
    this._bufLm = [];
    this._bufImg = [];
    this._bufRule = [];
    this._lmHistory = [];
    this._lastInfer = 0;
    this._stableCounter = {};
    this._inferCount = 0;

    // 裁剪用 canvas
    this._canvas = document.createElement('canvas');
    this._canvas.width = IMAGE_SIZE;
    this._canvas.height = IMAGE_SIZE;
    this._ctx = this._canvas.getContext('2d', { willReadFrequently: true });

    this._camera = null;
    this._hands = null;

    // ONNX 推理在 Web Worker 中运行，避免阻塞主线程动画
    this._worker = null;
    this._workerReady = false;
    this._workerBusy = false;
  }

  // ============================================================
  // 启动：先申请摄像头(立刻弹授权) → 初始化 MediaPipe → 加载模型 → 帧循环
  // ============================================================
  async start() {
    if (typeof window.Hands === 'undefined') {
      this.onStatus('依赖未加载（需联网加载 MediaPipe）');
      throw new Error('GestureManager: 缺少 Hands 全局依赖');
    }

    // 1) 先申请摄像头权限 —— 放在最前，保证授权框第一时间弹出
    this.onStatus('请允许使用摄像头…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' },
        audio: false,
      });
      this.videoEl.srcObject = stream;
      await this.videoEl.play().catch(() => {});
      // 等到拿到真实分辨率
      await this._waitVideoReady();
    } catch (e) {
      this.onStatus('摄像头被拒绝或不可用（已回退 Enter 键）');
      throw e;
    }

    // 2) 初始化 MediaPipe Hands
    this.onStatus('正在初始化手势引擎…');
    this._hands = new window.Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`,
    });
    this._hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 0,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });
    this._hands.onResults((r) => this._onResults(r));
    try {
      await this._hands.initialize();
    } catch (e) {
      this.onStatus('手势引擎初始化失败');
      throw e;
    }

    // 3) 加载 ONNX 模型
    await this._initModel();

    // 4) 启动帧循环（自驱动，不依赖 camera_utils）
    this._startLoop();
    this.ready = this.modelLoaded;
  }

  /** 等待 video 元素就绪（拿到非零分辨率） */
  _waitVideoReady() {
    return new Promise((resolve) => {
      const check = () => {
        if (this.videoEl.videoWidth > 0 && this.videoEl.videoHeight > 0) resolve();
        else requestAnimationFrame(check);
      };
      check();
    });
  }

  /** 自驱动帧循环：把视频帧喂给 MediaPipe */
  _startLoop() {
    let processing = false;
    const loop = async () => {
      if (this._stopped) return;
      if (!processing && this.videoEl.videoWidth > 0) {
        processing = true;
        try { await this._hands.send({ image: this.videoEl }); } catch (e) {}
        processing = false;
      }
      this._rafId = requestAnimationFrame(loop);
    };
    this._rafId = requestAnimationFrame(loop);
  }

  stop() {
    this._stopped = true;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    if (this._worker) { this._worker.terminate(); this._worker = null; }
    const stream = this.videoEl && this.videoEl.srcObject;
    if (stream && stream.getTracks) stream.getTracks().forEach((t) => t.stop());
  }

  async _initModel() {
    this.onStatus('正在下载 AI 模型参数…');
    return new Promise((resolve, reject) => {
      // ONNX 推理在 Worker 中运行，避免阻塞主线程渲染
      const workerUrl = new URL('./js/workers/gesture.worker.js', location.href).href;
      this._worker = new Worker(workerUrl, { type: 'classic' });
      this._worker.onmessage = (e) => {
        const msg = e.data;
        if (msg.type === 'ready') {
          this._workerReady = true;
          this.modelLoaded = true;
          this.ready = true;
          this.onStatus('模型就绪，把手放到摄像头前');
          resolve();
        } else if (msg.type === 'result') {
          this._workerBusy = false;
          this._inferCount = (this._inferCount || 0) + 1;
          const probs = msg.probs;
          if (GESTURE_DEBUG) {
            const probStr = probs.map((p, i) => `${GESTURE_CLASSES[i]}:${(p * 100).toFixed(0)}%`).join(' ');
            console.log(`[手势识别 #${this._inferCount}] → ${GESTURE_CLASSES[msg.index]} (${(msg.confidence * 100).toFixed(0)}%) | ${probStr}`);
          }
          this._updateState(GESTURE_CLASSES[msg.index], msg.confidence);
        } else if (msg.type === 'error') {
          this._workerBusy = false;
          console.error('[GestureManager Worker]', msg.error);
          if (!this._workerReady) reject(new Error(msg.error));
        }
      };
      this._worker.onerror = (e) => {
        this.onStatus('模型加载失败：' + e.message);
        reject(e);
      };
      const modelUrl = new URL(this.modelUrl, location.href).href;
      this._worker.postMessage({ type: 'init', modelUrl });
    });
  }

  // ============================================================
  // 稳定化：连续 N 帧同手势才认定为稳定，并发出 justChanged
  // current = 当帧 argmax（最高概率手势，无阈值）；stable = 连续 N 帧稳定结果
  // ============================================================
  _updateState(name, conf) {
    this.confidence = conf;
    this.justChanged = false;
    this.handPresent = true;

    if (name !== this.current) {
      this._stableCounter[name] = (this._stableCounter[name] || 0) + 1;
      this._stableCounter[this.current] = 0;
      if (this._stableCounter[name] >= STABILITY_THRESHOLD) {
        this.justChangedName = name;
        this.justChanged = true;
        this.stable = name;
        this._stableCounter = {};
        this._stableCounter[name] = STABILITY_THRESHOLD;
      }
      this.current = name;
    } else {
      this._stableCounter[name] = (this._stableCounter[name] || 0) + 1;
      if (this._stableCounter[name] >= STABILITY_THRESHOLD) this.stable = name;
    }

    this._emitState();
  }

  _emitState() {
    this.onState({
      current: this.current,
      stable: this.stable,
      confidence: this.confidence,
      justChanged: this.justChanged,
      justChangedName: this.justChangedName,
      handPresent: this.handPresent,
    });
  }

  /**
   * 清空识别状态 —— 完成一步动作 / 切换区域 / 进入新关卡时调用。
   * 要求："状态使用过一次就要清空"，避免上一步的手势残留误触发下一步。
   */
  reset() {
    // 只清"决策状态"，保留滚动帧缓冲 —— 否则每次完成动作都要重新攒满 16 帧，
    // 表现为"关卡里识别迟迟没反应"。stableCounter 清零保证需要重新稳定一次。
    this.current = '__none__';
    this.stable = '__none__';
    this.confidence = 0;
    this.justChanged = false;
    this.justChangedName = '';
    this._stableCounter = {};
    this._emitState();
    if (GESTURE_DEBUG) console.log('[手势识别] 状态已清零（保留帧缓冲）');
  }

  // ============================================================
  // MediaPipe 回调 → 特征 → 推理
  // ============================================================
  _onResults(results) {
    if (!this.modelLoaded || !results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      if (this.modelLoaded) {
        this.onStatus('请将手放到摄像头前');
        if (this.handPresent) { this.handPresent = false; this._emitState(); }
      }
      return;
    }
    const landmarks = results.multiHandLandmarks[0];
    const lm = landmarks.map((p) => [p.x, p.y, p.z]);

    let xMin = 1, yMin = 1, xMax = 0, yMax = 0;
    const flat = new Float32Array(63);
    landmarks.forEach((p, i) => {
      flat[i*3] = p.x; flat[i*3+1] = p.y; flat[i*3+2] = p.z;
      xMin = Math.min(xMin, p.x); yMin = Math.min(yMin, p.y);
      xMax = Math.max(xMax, p.x); yMax = Math.max(yMax, p.y);
    });

    const vw = this.videoEl.videoWidth, vh = this.videoEl.videoHeight;
    const bbox = {
      xMin: Math.max(0, xMin*vw - 20),
      yMin: Math.max(0, yMin*vh - 20),
      width: (xMax-xMin)*vw + 40,
      height: (yMax-yMin)*vh + 40,
    };

    const img = this._preprocessImage(bbox);

    this._lmHistory.push(lm);
    if (this._lmHistory.length > 60) this._lmHistory = this._lmHistory.slice(-60);
    const rule = this._extractRuleFeatures(lm, this._lmHistory);

    this._bufLm.push(flat); this._bufImg.push(img); this._bufRule.push(rule);
    if (this._bufLm.length > NUM_FRAMES) { this._bufLm.shift(); this._bufImg.shift(); this._bufRule.shift(); }

    const now = performance.now();
    if (this._bufLm.length === NUM_FRAMES && (now - this._lastInfer > INFER_INTERVAL) && !this._workerBusy) {
      this._lastInfer = now;
      this._infer();
    }
  }

  _infer() {
    if (!this._worker || !this._workerReady || this._workerBusy) return;
    this._workerBusy = true;
    const lmData = new Float32Array(NUM_FRAMES * 63);
    const imgData = new Float32Array(NUM_FRAMES * 3 * IMAGE_SIZE * IMAGE_SIZE);
    const ruleData = new Float32Array(NUM_FRAMES * 36);
    for (let i = 0; i < NUM_FRAMES; i++) {
      lmData.set(this._bufLm[i], i*63);
      imgData.set(this._bufImg[i], i*3*IMAGE_SIZE*IMAGE_SIZE);
      ruleData.set(this._bufRule[i], i*36);
    }
    this._worker.postMessage({ type: 'infer', lmBuf: lmData, imgBuf: imgData, ruleBuf: ruleData });
  }

  // ============================================================
  // 图像预处理（复刻 torchvision Normalize）
  // ============================================================
  _preprocessImage(bbox) {
    this._ctx.drawImage(this.videoEl, bbox.xMin, bbox.yMin, bbox.width, bbox.height, 0, 0, IMAGE_SIZE, IMAGE_SIZE);
    const d = this._ctx.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE).data;
    const out = new Float32Array(3 * IMAGE_SIZE * IMAGE_SIZE);
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    const area = IMAGE_SIZE * IMAGE_SIZE;
    for (let i = 0; i < area; i++) {
      const r = d[i*4]/255, g = d[i*4+1]/255, b = d[i*4+2]/255;
      out[i] = (r - mean[0]) / std[0];
      out[area + i] = (g - mean[1]) / std[1];
      out[2*area + i] = (b - mean[2]) / std[2];
    }
    return out;
  }

  // ============================================================
  // 规则特征（完整移植 rule_features.py，共 36 维）
  // ============================================================
  _fingerCurvature(lm) {
    const idx = [[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]];
    return idx.map(([a, b, c, d]) => {
      const v1 = sub(lm[b], lm[a]), v2 = sub(lm[d], lm[c]);
      const n1 = norm(v1), n2 = norm(v2);
      if (n1 < 1e-6 || n2 < 1e-6) return 0;
      const cos = clamp(dot(v1, v2) / (n1*n2), -1, 1);
      return 1 - Math.acos(cos) / Math.PI;
    });
  }
  _palmCenter(lm) {
    const idx = [0,5,9,13,17], c = [0,0,0];
    for (const i of idx) { c[0]+=lm[i][0]; c[1]+=lm[i][1]; c[2]+=lm[i][2]; }
    return [c[0]/5, c[1]/5, c[2]/5];
  }
  _fingertipDistances(lm) {
    const c = this._palmCenter(lm);
    const tips = [4,8,12,16,20];
    const ds = tips.map((i) => norm(sub(lm[i], c)));
    const mx = Math.max(...ds) || 1;
    return ds.map((d) => d / mx);
  }
  _fingerExtended(lm) {
    const tips = [4,8,12,16,20], pips = [3,6,10,14,18];
    return tips.map((t, i) => (lm[t][1] < lm[pips[i]][1] ? 1 : 0));
  }
  _palmOrientation(lm) {
    const dir = sub(lm[9], lm[0]); const n = norm(dir);
    return n < 1e-6 ? [0,0,0] : div(dir, n);
  }
  _fingerSpreads(lm) {
    const tips = [4,8,12,16,20], sp = [];
    for (let i = 0; i < tips.length-1; i++) sp.push(norm(sub(lm[tips[i]], lm[tips[i+1]])));
    const mx = Math.max(...sp) || 1;
    return sp.map((s) => s / mx);
  }
  _grabbingFeatures(lm) {
    const tips = [4,8,12,16,20].map((i) => lm[i]);
    const ds = [];
    for (let i = 0; i < tips.length; i++) for (let j = i+1; j < tips.length; j++) ds.push(norm(sub(tips[i], tips[j])));
    const avg = ds.reduce((a, b) => a+b, 0) / ds.length;
    const cur = this._fingerCurvature(lm);
    const avgCur = cur.reduce((a, b) => a+b, 0) / cur.length;
    const c = this._palmCenter(lm);
    const td = [4,8,12,16,20].map((i) => norm(sub(lm[i], c)));
    const avgTd = td.reduce((a, b) => a+b, 0) / td.length;
    return [1 - Math.min(avg*10, 1), avgCur, 1 - Math.min(avgTd*5, 1)];
  }
  _tapFeatures(lm) {
    const cur = this._fingerCurvature(lm);
    const ext = this._fingerExtended(lm);
    const other = (ext[0]+ext[2]+ext[3]+ext[4]) / 4;
    const c = this._palmCenter(lm);
    const dist = norm(sub(lm[8], c));
    return [cur[1], Math.abs(ext[1] - other), Math.min(dist*5, 1)];
  }
  _dynamicFeatures(history) {
    const h = history.slice(-5);
    if (h.length < 2) return new Array(8).fill(0);
    try {
      const ow = h[0][0], nw = h[h.length-1][0];
      const vel = [(nw[0]-ow[0])/h.length, (nw[1]-ow[1])/h.length, (nw[2]-ow[2])/h.length];
      let acc = [0,0,0];
      if (h.length >= 3) {
        const vs = [];
        for (let i = 1; i < h.length; i++) vs.push(sub(h[i][0], h[i-1][0]));
        if (vs.length >= 2) acc = sub(vs[vs.length-1], vs[vs.length-2]);
      }
      const iv = norm(sub(h[h.length-1][8], h[0][8])) / h.length;
      const mv = norm(sub(h[h.length-1][12], h[0][12])) / h.length;
      return [...vel, ...acc, iv, mv];
    } catch (e) {
      return new Array(8).fill(0);
    }
  }
  _extractRuleFeatures(lm, history) {
    if (!lm || lm.length !== 21) return new Float32Array(36);
    const f = [];
    f.push(...this._fingerCurvature(lm));      // 5
    f.push(...this._fingertipDistances(lm));   // 5
    f.push(...this._fingerExtended(lm));       // 5
    f.push(...this._palmOrientation(lm));      // 3
    f.push(...this._fingerSpreads(lm));        // 4
    f.push(...this._grabbingFeatures(lm));     // 3
    f.push(...this._tapFeatures(lm));          // 3
    f.push(...(history && history.length >= 2 ? this._dynamicFeatures(history) : new Array(8).fill(0))); // 8
    return new Float32Array(f);
  }
}
