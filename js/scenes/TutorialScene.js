/**
 * TutorialScene —— 手势教学关卡（交互式）
 *
 * 目标：用六个手势 GIF 逐个教会玩家做出 tap / chopping / grabbing /
 *       stirring / pouring / tossing。每一步玩家必须照 GIF 真正做出该手势
 *       （摄像头识别到并保持一会儿）才能进入下一步；没有摄像头时可用 Enter 跳过。
 *
 * 摄像头方位提示（GIF 本身不含摄像头位置，这里额外用一个"📷 摄像头/屏幕"标记
 * 摆在 GIF 的对应方位 + 文字说明，告诉玩家手相对摄像头怎么摆）：
 *   tap      → 屏幕在左          chopping → 屏幕在左
 *   grabbing → 屏幕在下（手心面向摄像头）
 *   stirring → 屏幕在上（手背朝向摄像头）
 *   pouring  → 屏幕在上（手背朝向摄像头）
 *   tossing  → 屏幕在左
 *
 * 入口：
 *   - 首页"游戏教学"按钮 → 看完返回主菜单
 *   - 首次进关卡弹窗选"是" → 看完进入该关卡（携带 params.next + params.dish）
 */
import { Scene } from '../core/Scene.js';
import { setHint } from '../core/hud.js';
import { gesture, showGestureBadge, hideGestureBadge } from '../core/gesture.js';
import { ACTION_TO_GESTURE } from '../core/GestureManager.js';
import { markTutorialDone } from '../core/progress.js';
import { img, IMG } from '../data/assets.js';
import { audio } from '../core/audio.js';

// 完成一个手势需要稳定保持的累计时长(ms)
const HOLD_NEED = 1200;

// 电脑/摄像头方位图片
const SIDE_IMG = {
  left: img(IMG.computerLeft),
  top: img(IMG.computerTop),
  bottom: img(IMG.computerBottom),
};

// 六个手势教学步骤（顺序即学习顺序）
const GESTURES = [
  {
    action: 'tap', icon: '👆', name: '点击 Tap', gif: img(IMG.gifTap), side: 'left',
    desc: '伸出食指，像点屏幕一样轻点一下。游戏里用它来「确认 / 上菜」。',
    facing: '手指侧对摄像头',
  },
  {
    action: 'chopping', icon: '🔪', name: '切菜 Chopping', gif: img(IMG.gifChopping), side: 'left',
    desc: '手掌伸直，像菜刀一样上下劈砍。用来在砧板上「切菜」。',
    facing: '手掌侧对摄像头',
  },
  {
    action: 'grabbing', icon: '✋', name: '抓取 Grabbing', gif: img(IMG.gifGrabbing), side: 'bottom',
    desc: '五指张开再握拢，像抓起食材。用来「取放食材」。',
    facing: '手心面向摄像头',
  },
  {
    action: 'stirring', icon: '🥄', name: '搅拌 Stirring', gif: img(IMG.gifStirring), side: 'top',
    desc: '手指朝下，像握勺子一样画圈搅动。用来「腌肉 / 搅拌」。',
    facing: '手背朝向摄像头',
  },
  {
    action: 'pouring', icon: '🫗', name: '倒入 Pouring', gif: img(IMG.gifPouring), side: 'top',
    desc: '手腕翻转，像端起瓶子往下倒。用来「倒油 / 倒料汁」。',
    facing: '手背朝向摄像头',
  },
  {
    action: 'tossing', icon: '🔥', name: '颠锅 Tossing', gif: img(IMG.gifTossing), side: 'left',
    desc: '手掌托住向上一抛，像颠炒锅。炒菜时用来「颠锅」。',
    facing: '手掌侧对摄像头',
  },
];

// 步骤总表：欢迎页 + 6 个手势 + 完成页
const STEPS = [
  { type: 'intro' },
  ...GESTURES.map((g) => ({ type: 'gesture', ...g })),
  { type: 'done' },
];

export class TutorialScene extends Scene {
  constructor(manager) {
    super(manager);
    this.idx = 0;
    this._hold = 0;
    this._lastTs = 0;
    this._stepDone = false;
  }

  render() {
    const root = document.createElement('div');
    root.className = 'tutorial-scene';
    root.innerHTML = `
      <div class="cook-back" data-skip>跳过教程 ›</div>
      <div class="tut2-card">
        <div class="tut2-head">
          <span class="tut2-head__deco">❖</span>
          <span class="tut2-title" data-title>手势教学</span>
          <span class="tut2-head__deco">❖</span>
        </div>
        <div class="tut2-progress" data-steps></div>

        <div class="tut2-body" data-body></div>

        <div class="tut2-foot">
          <div class="tut2-hint" data-foothint></div>
        </div>
      </div>
    `;
    this._titleEl = root.querySelector('[data-title]');
    this._stepsEl = root.querySelector('[data-steps]');
    this._bodyEl = root.querySelector('[data-body]');
    this._footHintEl = root.querySelector('[data-foothint]');
    root.querySelector('[data-skip]').addEventListener('click', () => this._finish());

    // 顶部步骤指示（6 个手势）
    this._stepsEl.innerHTML = GESTURES
      .map((g, i) => `<span class="tut2-step" data-step="${i}"><i>${g.icon}</i><b>${g.name.split(' ')[0]}</b></span>`)
      .join('');
    this._stepDots = Array.from(this._stepsEl.querySelectorAll('.tut2-step'));

    return root;
  }

  onEnter(params) {
    this.next = (params && params.next) || null;
    this.nextParams = (params && params.dish) ? { dish: params.dish } : {};
    this.idx = 0;

    // 启动手势引擎（与关卡共用同一单例；无摄像头则回退 Enter）
    showGestureBadge('手势启动中…', 'loading');
    gesture.ensureStarted('./model.onnx').then((ok) => {
      showGestureBadge(ok ? '🤚 手势就绪' : '手势不可用 · 用 Enter 跳过', ok ? 'on' : 'off');
      this._renderStep();
    });

    this._unsub = gesture.subscribe((type) => {
      if (type === 'state') this._onGestureState();
    });

    // 手势保持累计的 tick
    this._tick = setInterval(() => this._tickHold(), 80);

    this._renderStep();
    setHint([
      { key: '照着 GIF 做手势', label: '完成后自动进入下一步' },
      { key: 'Enter', label: '无摄像头时跳过本步' },
      { key: 'Esc', label: '跳过教程' },
    ]);
  }

  onExit() {
    setHint([]);
    hideGestureBadge();
    if (this._unsub) this._unsub();
    if (this._tick) clearInterval(this._tick);
    audio.stopAllLoops();
  }

  _curStep() { return STEPS[this.idx]; }

  _renderStep() {
    const step = this._curStep();
    this._hold = 0;
    this._lastTs = 0;
    this._stepDone = false;
    gesture.reset();   // 清掉上一手势的稳定态，避免直接命中下一步

    // 顶部步骤点高亮（gesture 步从 idx-1 起）
    const gi = step.type === 'gesture' ? this.idx - 1 : (step.type === 'done' ? GESTURES.length : -1);
    this._stepDots.forEach((el, i) => {
      el.classList.toggle('is-active', i === gi);
      el.classList.toggle('is-done', i < gi);
    });

    if (step.type === 'intro') {
      this._titleEl.textContent = '手势教学';
      this._bodyEl.innerHTML = `
        <div class="tut2-intro">
          <div class="tut2-intro__icon">🌶️🤚</div>
          <p class="tut2-intro__lead">欢迎来到湘菜大师！这一关带你学会六种做菜手势。</p>
          <p class="tut2-intro__sub">每一步请照着画面里的 <b>GIF</b> 做出对应手势，
            摄像头识别到并保持一会儿就会自动进入下一步。</p>
          <p class="tut2-intro__sub">没有摄像头也没关系，可以随时按 <b>Enter</b> 跳过当前手势。</p>
          <div class="tut2-bigbtn" data-next>开始学习 · 按 Enter / 👆点击</div>
        </div>`;
      this._footHintEl.innerHTML = '准备好就开始吧～';
      const btn = this._bodyEl.querySelector('[data-next]');
      if (btn) btn.addEventListener('click', () => this._advance());
      return;
    }

    if (step.type === 'done') {
      this._titleEl.textContent = '全部学会啦！';
      this._bodyEl.innerHTML = `
        <div class="tut2-intro">
          <div class="tut2-intro__icon">🎉🍳</div>
          <p class="tut2-intro__lead">六种手势都掌握了，可以下厨啦！</p>
          <div class="tut2-recap">
            ${GESTURES.map((g) => `<span class="tut2-recap__item">${g.icon} ${g.name.split(' ')[0]}</span>`).join('')}
          </div>
          <div class="tut2-bigbtn" data-next>${this.next ? '进入关卡 · 开始制作' : '完成 · 返回主菜单'}</div>
        </div>`;
      this._footHintEl.innerHTML = '按 Enter / 👆点击 继续';
      audio.play('success');
      const btn = this._bodyEl.querySelector('[data-next]');
      if (btn) btn.addEventListener('click', () => this._finish());
      return;
    }

    // 手势练习页
    this._titleEl.textContent = `${step.icon} ${step.name}`;
    this._bodyEl.innerHTML = `
      <div class="tut2-practice">
        <div class="tut2-stage is-${step.side}">
          <img class="tut2-computer" src="${SIDE_IMG[step.side]}" alt="电脑视角" />
          <div class="tut2-gifwrap">
            <img class="tut2-gif" src="${step.gif}" alt="${step.name}" />
            <div class="tut2-facing">${step.facing}</div>
          </div>
        </div>
        <div class="tut2-side">
          <div class="tut2-distance">📏 手部动作需距离摄像头 20 厘米</div>
          <div class="tut2-desc">${step.desc}</div>
          <div class="tut2-tip">🤚 ${step.facing}</div>
          <div class="tut2-status" data-status>把手放到摄像头前，照着 GIF 做「${step.name.split(' ')[0]}」</div>
          <div class="tut2-hold"><div class="tut2-hold__fill" data-fill></div></div>
          <div class="tut2-skip" data-skip2>没有摄像头？按 Enter 跳过本步 ›</div>
        </div>
      </div>`;
    this._statusEl = this._bodyEl.querySelector('[data-status]');
    this._fillEl = this._bodyEl.querySelector('[data-fill]');
    this._footHintEl.innerHTML = `做出「${step.name.split(' ')[0]}」手势并保持约 1 秒即可过关`;
    const sk = this._bodyEl.querySelector('[data-skip2]');
    if (sk) sk.addEventListener('click', () => this._completeGesture(true));
  }

  _onGestureState() {
    const step = this._curStep();
    if (!step || step.type !== 'gesture' || this._stepDone) return;
    // 实时更新识别提示
    if (this._statusEl) {
      if (!gesture.available) {
        this._statusEl.textContent = '摄像头不可用，可按 Enter 跳过本步';
      } else if (!gesture.handPresent) {
        this._statusEl.textContent = '没看到手，把手放到摄像头前～';
      } else {
        const cur = gesture.stable === '__none__' ? '识别中…' : gesture.stable;
        this._statusEl.textContent = `当前识别：${cur}`;
      }
    }
  }

  _tickHold() {
    const step = this._curStep();
    if (!step || step.type !== 'gesture' || this._stepDone) return;
    if (!gesture.available) return;

    const need = ACTION_TO_GESTURE[step.action];
    const match = gesture.handPresent && gesture.stable === need;
    const now = performance.now();
    if (match) {
      if (this._lastTs) this._hold += now - this._lastTs;
      this._lastTs = now;
    } else {
      this._lastTs = 0;
      // 轻微回退，避免误判残留（但不归零，体验更宽容）
      this._hold = Math.max(0, this._hold - 40);
    }
    const ratio = Math.min(1, this._hold / HOLD_NEED);
    if (this._fillEl) this._fillEl.style.width = (ratio * 100) + '%';
    if (this._hold >= HOLD_NEED) this._completeGesture(false);
  }

  _completeGesture(skipped) {
    if (this._stepDone) return;
    this._stepDone = true;
    if (this._fillEl) this._fillEl.style.width = '100%';
    if (this._statusEl) this._statusEl.innerHTML = skipped ? '已跳过 ✓' : '✅ 做得好！手势正确！';
    audio.play(skipped ? 'ui' : 'reward');
    // 短暂停留后进入下一步
    setTimeout(() => this._advance(), skipped ? 250 : 850);
  }

  _advance() {
    if (this.idx < STEPS.length - 1) {
      this.idx++;
      this._renderStep();
    } else {
      this._finish();
    }
  }

  onInput(action) {
    const step = this._curStep();
    switch (action) {
      case 'confirm':
        if (step.type === 'intro') this._advance();
        else if (step.type === 'done') this._finish();
        else this._completeGesture(true);   // 手势页：Enter = 跳过本步（无摄像头兜底）
        break;
      case 'back':
        this._finish();
        break;
    }
  }

  _finish() {
    markTutorialDone();
    if (this.next) this.manager.go(this.next, this.nextParams);
    else this.manager.go('menu');
  }
}
