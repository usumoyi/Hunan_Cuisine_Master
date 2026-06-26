/**
 * MenuScene —— 开始界面
 * 俯视视角，中央垂直排列木质金边古典按钮。
 * 导航：W/S 移动焦点；Enter / 👆点击 确认。
 *
 * 新增：
 *   - 顶部状态横幅：摄像头/模型加载进度的趣味提示（厨房准备中…）。
 *   - "游戏教学"按钮 → 教程界面。
 */
import { Scene } from '../core/Scene.js';
import { setHint } from '../core/hud.js';
import { attachTapConfirm, gesture } from '../core/gesture.js';
import { img, IMG } from '../data/assets.js';

const BUTTONS = [
  { key: 'start', label: '开始游戏', action: (sm) => sm.go('level-select') },
  { key: 'recipe', label: '查看菜谱', action: (sm) => sm.go('recipe') },
  { key: 'tutorial', label: '游戏教学', action: (sm) => sm.go('tutorial') },
  { key: 'quit', label: '退出游戏', action: () => MenuScene.quit() },
];

// 模型/摄像头不同阶段的趣味提示（就绪后明确告知"摄像头已就绪"）
const FUN_STATUS = [
  { match: '请允许', text: '🎥 请允许使用摄像头，大厨要看你的手艺~' },
  { match: '初始化', text: '🔪 厨房准备中，磨刀霍霍…' },
  { match: '下载', text: '🍲 AI 大厨正在热锅下油…' },
  { match: '模型', text: '🍲 AI 大厨正在热锅下油…' },
  { match: '就绪', text: '✅ 摄像头已就绪，随时开炒！' },
  { match: '放到摄像头', text: '✅ 摄像头已就绪，把手伸到镜头前试试~' },
  { match: '失败', text: '⚠️ 摄像头没就位，可用 Enter 键照常游玩' },
  { match: '不可用', text: '⚠️ 没有摄像头？没关系，用 Enter 键也能做菜！' },
];

function funText(raw) {
  const hit = FUN_STATUS.find((f) => raw && raw.includes(f.match));
  return hit ? hit.text : raw;
}

export class MenuScene extends Scene {
  constructor(manager) {
    super(manager);
    this.index = 0;
    this._btnEls = [];
  }

  render() {
    const root = document.createElement('div');
    root.className = 'menu-scene';
    root.style.backgroundImage = `url("${img(IMG.backgroundMenu)}")`;
    root.innerHTML = `
      <div class="menu-status" data-status>🍳 厨房准备中…</div>
      <div class="menu-logo">
        <img src="${img(IMG.logo)}" alt="湘菜大师" class="menu-logo__img" />
      </div>
      <div class="menu-buttons"></div>
    `;
    this._statusEl = root.querySelector('[data-status]');
    const list = root.querySelector('.menu-buttons');
    this._btnEls = BUTTONS.map((btn, i) => {
      const el = document.createElement('div');
      el.className = 'wood-btn';
      el.dataset.index = String(i);
      el.innerHTML = `<span class="wood-btn__text">${btn.label}</span>`;
      list.appendChild(el);
      return el;
    });
    return root;
  }

  onEnter() {
    this.index = 0;
    this._updateFocus();
    setHint([
      { key: 'W / S', label: '选择' },
      { key: 'Enter / 👆点击', label: '确认' },
    ]);
    // 监听手势启动状态 → 趣味提示
    this._setStatus(gesture.available ? '✅ 灶火已旺，随时开炒！' : '🍳 厨房准备中…', gesture.available ? 'ok' : 'loading');
    this._unsub = gesture.subscribe((type, payload) => {
      if (type === 'status') this._setStatus(funText(payload), gesture.available ? 'ok' : 'loading');
      else if (type === 'state' && gesture.available) this._setStatus('✅ 摄像头已就绪，把手伸到镜头前确认~', 'ok');
    });
    this._detachTap = attachTapConfirm(this);
  }

  onExit() {
    if (this._detachTap) this._detachTap();
    if (this._unsub) this._unsub();
  }

  _setStatus(text, state) {
    if (!this._statusEl) return;
    this._statusEl.textContent = text;
    this._statusEl.className = 'menu-status is-' + (state || 'loading');
  }

  _updateFocus() {
    this._btnEls.forEach((el, i) => el.classList.toggle('is-focused', i === this.index));
  }

  onInput(action) {
    switch (action) {
      case 'up': case 'left':
        this.index = (this.index - 1 + BUTTONS.length) % BUTTONS.length;
        this._updateFocus(); break;
      case 'down': case 'right':
        this.index = (this.index + 1) % BUTTONS.length;
        this._updateFocus(); break;
      case 'confirm': this._confirm(); break;
    }
  }

  _confirm() {
    const el = this._btnEls[this.index];
    el.classList.add('is-pressed');
    setTimeout(() => el && el.classList.remove('is-pressed'), 150);
    BUTTONS[this.index].action(this.manager);
  }

  static quit() {
    const ok = window.confirm('确定要退出游戏吗？');
    if (!ok) return;
    // 1) 关闭摄像头 + 手势引擎
    try { gesture.shutdown(); } catch (e) {}
    // 2) 展示告别页：byebye 图按原始比例居中显示（不缩放铺满），叠暗色遮罩 + 金边卡片
    //    保证"感谢游玩，江湖再见"文字清晰可读。
    const bg = img(IMG.byebye);
    document.body.innerHTML = `
      <div style="position:fixed;inset:0;overflow:hidden;background:#1d1208;
                  display:flex;align-items:center;justify-content:center;">
        <img src="${bg}" alt="byebye" style="max-width:100%;max-height:100%;
                  object-fit:contain;display:block;" />
        <div style="position:absolute;inset:0;
                    background:radial-gradient(circle at 50% 46%, rgba(0,0,0,0.30), rgba(0,0,0,0.58) 100%);"></div>
        <div style="position:relative;text-align:center;padding:34px 56px;
                    background:rgba(20,12,6,0.42);backdrop-filter:blur(3px);
                    border:2px solid rgba(212,175,55,0.7);border-radius:20px;
                    box-shadow:0 12px 40px rgba(0,0,0,0.6),inset 0 0 0 1px rgba(240,216,120,0.2);">
          <div style="font-family:'KaiTi','STKaiti',serif;font-weight:bold;font-size:46px;
                      letter-spacing:10px;color:#f0d878;
                      text-shadow:0 0 4px rgba(0,0,0,0.9),0 2px 10px rgba(0,0,0,0.95),
                                  0 0 18px rgba(240,216,120,0.45);">感谢游玩，江湖再见</div>
          <div style="margin-top:14px;font-family:serif;font-size:18px;letter-spacing:6px;
                      color:#f2e4c4;text-shadow:0 2px 8px rgba(0,0,0,0.95);">湘 菜 大 师 · 后会有期 👋</div>
        </div>
      </div>`;
    // 3) 尝试关闭网页（脚本打开的窗口可直接 close；否则跳转 about:blank 兜底）
    setTimeout(() => {
      window.open('', '_self');
      window.close();
      // 若浏览器不允许 close（非脚本打开的标签），兜底跳空白页
      setTimeout(() => { try { location.replace('about:blank'); } catch (e) {} }, 200);
    }, 2600);
  }
}
