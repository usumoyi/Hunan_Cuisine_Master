/**
 * audio.js —— 全局音频管理（单一数据源 + 单例）
 *
 * 设计原则（与项目其它模块一致：纯能力层，不读写游戏判定状态）：
 *   - 集中登记所有音频文件名（SFX 常量表），避免散落字符串拼写错误。
 *   - 提供四类播放能力：
 *       play(name)        一次性音效（可重叠，自动从头播）
 *       startLoop(name)   循环播放（返回句柄；同名重复调用复用同一实例）
 *       stopLoop(name)    停止某个循环
 *       loopFor(name, ms) 循环播放并在 ms 后自动停止（用于"循环到动画结束"）
 *       setBgm(name)      切换背景音乐（循环；与上一首不同才切换，做淡入淡出）
 *   - 浏览器自动播放限制：首次用户交互(按键/点击/触摸)前 AudioContext/<audio> 可能被拦截。
 *     这里在首次交互时统一"解锁"，并补播待播的 BGM。
 *
 * 文件位于 D:/cookinggame/Music/，相对文档(index.html)为 ./Music/。
 * 文件名含特殊字符(括号/&)，统一用 encodeURI 处理。
 */

const BASE = './Music/';

/** SFX/BGM 文件名常量表（必须与 Music/ 下真实文件名完全一致，含扩展名） */
export const SND = {
  bgmMenu: 'Background_menu.mp3',       // 非厨房场景 BGM（循环）
  bgmKitchen: 'Background_kitchen.mp3', // 厨房(备菜/烹饪)BGM（循环）
  success: 'success.mp3',               // 上菜成功（一次）
  ui: 'UI.mp3',                         // 选择实体切换（一次）
  reward: 'reward.mp3',                 // 完成一个做菜步骤（一次）
  tossing: 'tossing.mp3',               // 颠锅（循环，与动画同长）
  pouringS: 'pouring(S).mp3',           // 固体倾倒（循环，与动画同长）
  pouringL: 'pouring(L).mp3',           // 液体倾倒（循环，与动画同长）
  grabbing: 'grabbing.mp3',             // 抓取完成（一次）
  chopping: 'chopping.mp3',             // 切菜（循环，至切菜动画完成）
  tapEnter: 'tap&enter.mp3',            // tap 手势 / Enter 键（一次）
  stirring: 'stirring.mp3',             // 搅拌(非擂)（循环，至动画结束）
  grinding: 'grinding.mp3',             // 擂（循环，至动画结束）
  stirFried: 'stir_fried.mp3',          // 炒菜流程（循环，至炒菜完成）
  boiling: 'boiling.mp3',               // 煮鸡蛋（循环，至煮蛋完成）
  wrong: 'wrong.mp3',                   // 错误操作：选错工位/做错手势（一次）
};

const path = (file) => encodeURI(BASE + file);

class AudioHub {
  constructor() {
    this._buffers = new Map();   // name -> 用于一次性播放的"模板" HTMLAudioElement
    this._loops = new Map();     // name -> 正在循环的 HTMLAudioElement
    this._loopTimers = new Map();// name -> loopFor 的自动停止定时器
    this._bgm = null;            // 当前 BGM 的 HTMLAudioElement
    this._bgmName = null;        // 当前 BGM 名称
    this._pendingBgm = null;     // 解锁前待播的 BGM
    this._unlocked = false;
    this._enabled = true;
    this.bgmVolume = 0.36;   // 背景音乐音量（在 0.45 基础上调低 20%）
    this.sfxVolume = 0.9;
    this._installUnlock();
  }

  /** 首次用户交互时解锁音频播放（绕过浏览器自动播放限制） */
  _installUnlock() {
    const unlock = () => this.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('touchstart', unlock);
    this._unlockFns = unlock;
  }

  /** 真正执行解锁：补播待播 BGM，移除监听。可被开场遮罩主动调用。 */
  unlock() {
    if (this._unlocked) return;
    this._unlocked = true;
    const fn = this._unlockFns;
    if (fn) {
      window.removeEventListener('keydown', fn);
      window.removeEventListener('pointerdown', fn);
      window.removeEventListener('touchstart', fn);
    }
    // 补播待播 BGM
    if (this._pendingBgm) { const n = this._pendingBgm; this._pendingBgm = null; this._bgmName = null; this.setBgm(n); }
  }

  /**
   * 显示开场介绍遮罩 —— 兼顾"游戏背景介绍"与"浏览器需用户手势才能播放音乐"两个需求。
   * 玩家点击后：解锁音频 + 播放 BGM + 移除遮罩。
   */
  showStartOverlay() {
    if (this._unlocked || this._overlay) return;
    const ov = document.createElement('div');
    ov.id = 'audio-start-overlay';
    ov.innerHTML = `
      <div class="audio-start__card">
        <div class="audio-start__icon">🥢🔥</div>
        <div class="audio-start__title">湘菜大师</div>
        <div class="audio-start__sub">Hunan Food Master · 手势烹饪体验</div>
        <div class="audio-start__intro">
          欢迎来到湘菜大师！这里是一方烟火气十足的湘菜灶台。<br/>
          系统会带你走进「备菜区」与「烹饪区」，对着镜头做出
          <b>切菜、搅拌、颠锅、抓取、倒料、点击</b>等手势，
          亲手烹出一道道地道湘菜。<br/>
          切配、爆炒、起锅装盘，跟着任务清单一步步来，享受下厨的乐趣。
        </div>
        <div class="audio-start__btn">点击进入 · 开始下厨</div>
      </div>`;
    const stage = document.getElementById('game-stage') || document.body;
    stage.appendChild(ov);
    this._overlay = ov;
    const go = () => {
      this.unlock();
      ov.classList.add('is-hide');
      setTimeout(() => { ov.remove(); this._overlay = null; }, 360);
    };
    ov.addEventListener('click', go);
    ov.addEventListener('pointerdown', go);
  }

  setEnabled(flag) {
    this._enabled = flag;
    if (!flag) { this.stopAllLoops(); if (this._bgm) this._bgm.pause(); }
    else if (this._bgm) this._bgm.play().catch(() => {});
  }

  /** 预加载（可在启动时调用，进游戏零卡顿）。失败静默忽略，不影响游戏。 */
  preload(names) {
    (names || Object.keys(SND)).forEach((key) => {
      const file = SND[key] || key;
      if (this._buffers.has(file)) return;
      try {
        const a = new Audio(path(file));
        a.preload = 'auto';
        this._buffers.set(file, a);
      } catch (e) { /* 忽略 */ }
    });
  }

  _file(name) { return SND[name] || name; }

  /** 一次性播放（可重叠：克隆模板节点播放，互不打断） */
  play(name, { volume } = {}) {
    if (!this._enabled) return;
    const file = this._file(name);
    let tpl = this._buffers.get(file);
    if (!tpl) { tpl = new Audio(path(file)); this._buffers.set(file, tpl); }
    try {
      const node = tpl.cloneNode();
      node.volume = volume != null ? volume : this.sfxVolume;
      node.play().catch(() => {});
    } catch (e) { /* 忽略 */ }
  }

  /** 开始循环播放（同名已在播则不重复创建） */
  startLoop(name, { volume } = {}) {
    if (!this._enabled) return null;
    const file = this._file(name);
    let el = this._loops.get(file);
    if (el) { return el; }
    try {
      el = new Audio(path(file));
      el.loop = true;
      el.volume = volume != null ? volume : this.sfxVolume;
      el.play().catch(() => {});
      this._loops.set(file, el);
      return el;
    } catch (e) { return null; }
  }

  /** 停止某循环 */
  stopLoop(name) {
    const file = this._file(name);
    const t = this._loopTimers.get(file);
    if (t) { clearTimeout(t); this._loopTimers.delete(file); }
    const el = this._loops.get(file);
    if (el) {
      try { el.pause(); el.currentTime = 0; } catch (e) {}
      this._loops.delete(file);
    }
  }

  /** 循环播放并在 ms 后自动停止（"循环到动画结束"）。重复调用会刷新定时器。 */
  loopFor(name, ms, opts = {}) {
    if (!this._enabled) return;
    const file = this._file(name);
    this.startLoop(name, opts);
    const prev = this._loopTimers.get(file);
    if (prev) clearTimeout(prev);
    const t = setTimeout(() => { this.stopLoop(name); }, Math.max(0, ms));
    this._loopTimers.set(file, t);
  }

  stopAllLoops() {
    Array.from(this._loops.keys()).forEach((file) => this.stopLoop(file));
  }

  /** 切换 BGM（循环）；与当前同一首则不动。带简单淡入淡出。 */
  setBgm(name) {
    const file = this._file(name);
    if (this._bgmName === file && this._bgm) return;
    if (!this._unlocked) { this._pendingBgm = name; this._bgmName = file; return; }
    // 淡出旧 BGM
    const old = this._bgm;
    if (old) this._fadeOut(old, 350);
    // 淡入新 BGM
    try {
      const el = new Audio(path(file));
      el.loop = true;
      el.volume = 0;
      el.play().catch(() => {});
      this._fadeIn(el, this.bgmVolume, 450);
      this._bgm = el;
      this._bgmName = file;
    } catch (e) { /* 忽略 */ }
  }

  stopBgm() {
    if (this._bgm) { this._fadeOut(this._bgm, 300); this._bgm = null; this._bgmName = null; }
  }

  _fadeIn(el, target, ms) {
    const steps = 12, dt = ms / steps; let i = 0;
    const id = setInterval(() => {
      i++; el.volume = Math.min(target, (i / steps) * target);
      if (i >= steps) clearInterval(id);
    }, dt);
  }
  _fadeOut(el, ms) {
    const start = el.volume, steps = 10, dt = ms / steps; let i = 0;
    const id = setInterval(() => {
      i++; el.volume = Math.max(0, start * (1 - i / steps));
      if (i >= steps) { clearInterval(id); try { el.pause(); } catch (e) {} }
    }, dt);
  }
}

export const audio = new AudioHub();
