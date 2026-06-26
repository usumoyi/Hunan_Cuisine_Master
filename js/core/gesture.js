/**
 * gesture.js —— 全局手势单例 + 状态广播
 *
 * 封装一个进程级 GestureManager 单例：摄像头与模型只初始化一次，
 * 各场景共享同一份手势状态。场景通过 subscribe() 监听状态变化。
 *
 * 设计：手势识别为"增强"而非"必需" —— 若摄像头授权失败或依赖未加载，
 * available 置 false，游戏继续用 Enter 键操作（在 CookingScene 中回退）。
 */
import { GestureManager } from './GestureManager.js';
import { audio } from './audio.js';

class GestureHub {
  constructor() {
    this.manager = null;
    this.available = false;   // 手势是否可用（模型+摄像头就绪）
    this.starting = false;
    this.statusText = '手势未启动';
    this._subs = new Set();
    this.state = { current: '__none__', stable: '__none__', confidence: 0, justChanged: false, handPresent: false };
  }

  /** 懒启动：第一次进入需要手势的场景时调用。重复调用安全。 */
  async ensureStarted(modelUrl = './model.onnx') {
    if (this.available || this.starting) return this.available;
    this.starting = true;
    const videoEl = document.getElementById('inputVideo');
    this.manager = new GestureManager({
      modelUrl,
      videoEl,
      onState: (s) => { this.state = s; this._emit('state', s); },
      onStatus: (t) => { this.statusText = t; this._emit('status', t); },
    });
    try {
      await this.manager.start();
      this.available = !!this.manager.ready;
    } catch (e) {
      console.warn('[GestureHub] 手势不可用，回退键盘：', e);
      this.available = false;
      this.statusText = '手势不可用（已回退 Enter 键）';
      this._emit('status', this.statusText);
    }
    this.starting = false;
    return this.available;
  }

  subscribe(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
  _emit(type, payload) { this._subs.forEach((fn) => fn(type, payload)); }

  /** 清空识别状态（透传给底层）。完成动作/切区/进新关卡时调用。 */
  reset() { if (this.manager) this.manager.reset(); }

  /** 彻底关闭：停止摄像头轨道与帧循环（退出游戏时调用）。 */
  shutdown() {
    try { if (this.manager) this.manager.stop(); } catch (e) {}
    this.available = false;
    this.starting = false;
    this.manager = null;
  }

  /**
   * 订阅"点击(tap)确认"事件 —— 供菜单类界面用手势代替 Enter。
   * 无阈值：只要当帧 argmax(最高概率手势) 稳定为「点击」即触发；
   * 边沿触发 + 冷却防连发，离开点击手势后重新武装。
   * @param {function} fn 触发回调
   * @param {object} [opt] { cooldown=1200 }
   * @returns {function} 取消订阅
   */
  subscribeTap(fn, { cooldown = 1200 } = {}) {
    let last = 0;
    let armed = true;   // 需先离开"点击"才能再次触发
    return this.subscribe((type, payload) => {
      if (type !== 'state') return;
      const isTap = payload.stable === '点击' && payload.handPresent;
      const now = performance.now();
      if (isTap && armed && now - last > cooldown) {
        last = now;
        armed = false;
        audio.play('tapEnter');   // tap 手势 = tap/enter 音（全场景，与 Enter 键一致）
        fn();
      } else if (!isTap) {
        armed = true;
      }
    });
  }

  get stable() { return this.state.stable; }
  get confidence() { return this.state.confidence; }
  get current() { return this.state.current; }
  get handPresent() { return this.state.handPresent; }
}

export const gesture = new GestureHub();

/**
 * attachTapConfirm —— 给"菜单类"场景一键接入「👆点击手势 = 确认」。
 *
 * 行为：进入场景时确保摄像头/模型启动；识别到稳定的点击手势即调用 onConfirm()
 *（默认等价于 scene.onInput('confirm')）。键盘 Enter 仍然可用，互不冲突。
 * 同时维护右上角的手势状态角标。
 *
 * @param {Scene} scene  调用方场景（需有 onInput 方法）
 * @param {object} [opt]
 * @param {function} [opt.onConfirm] 自定义确认回调；默认 () => scene.onInput('confirm')
 * @returns {function} 解绑函数（在 scene.onExit 调用）
 */
export function attachTapConfirm(scene, { onConfirm } = {}) {
  const confirm = onConfirm || (() => scene.onInput('confirm'));
  const offs = [];

  // 状态角标
  showGestureBadge('手势启动中…', 'loading');
  offs.push(
    gesture.subscribe((type, payload) => {
      if (type === 'status') {
        if (!gesture.available) showGestureBadge(payload, 'loading');
      } else if (type === 'state' && gesture.available) {
        const g = payload.handPresent ? payload.stable : '未检测到手';
        showGestureBadge(`🤚 ${g} · 👆点击=确认`, 'on');
      }
    })
  );

  // tap → 确认
  offs.push(gesture.subscribeTap(() => confirm()));

  // 启动（已启动则直接返回）
  gesture.ensureStarted('./model.onnx').then((ok) => {
    showGestureBadge(ok ? '🤚 手势就绪 · 👆点击=确认' : '手势不可用 · 用 Enter', ok ? 'on' : 'off');
  });

  return () => {
    offs.forEach((off) => off && off());
    hideGestureBadge();
  };
}

// ---------------- 手势状态角标（全局单例 DOM） ----------------
let _badgeEl = null;
function _ensureBadge() {
  if (_badgeEl) return _badgeEl;
  const stage = document.getElementById('game-stage') || document.body;
  _badgeEl = document.createElement('div');
  _badgeEl.id = 'gesture-badge';
  stage.appendChild(_badgeEl);
  return _badgeEl;
}
export function showGestureBadge(text, state = 'on') {
  const el = _ensureBadge();
  el.textContent = text;
  el.className = 'is-' + state;
  el.style.display = 'block';
}
export function hideGestureBadge() {
  if (_badgeEl) _badgeEl.style.display = 'none';
}
