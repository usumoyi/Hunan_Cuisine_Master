/**
 * InputManager —— 全局键盘输入管理
 * 处理 W/A/S/D + Enter + 数字1/2，并以语义事件的形式广播给当前场景。
 * 设计要点：
 *  - 不直接操作 DOM，只负责把"物理按键"翻译成"语义动作"
 *    (up/down/left/right/confirm/tab1/tab2/back)
 *  - 场景通过 setHandler() 注册自己的处理函数，切换场景时自动覆盖，互不干扰
 *  - 预留 back(Esc) 等动作接口，后续扩展返回逻辑时可直接启用
 */

const KEY_MAP = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  Enter: 'confirm',
  // 烹饪界面：1=备菜区, 2=烹饪区（主键盘 + 小键盘都支持）
  Digit1: 'tab1',
  Digit2: 'tab2',
  Numpad1: 'tab1',
  Numpad2: 'tab2',
  // 预留：后续可启用返回键
  Escape: 'back',
};

import { audio } from './audio.js';

// 触发 UI 音效（选择实体切换）的语义动作；confirm 单独走 tap/enter 音。
const UI_ACTIONS = new Set(['up', 'down', 'left', 'right', 'tab1', 'tab2']);

class InputManager {
  constructor() {
    this._handler = null;
    this._enabled = true;
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  /** 当前场景注册其动作处理器 (action) => void */
  setHandler(fn) {
    this._handler = fn;
  }

  /** 临时启用 / 禁用输入（如过场动画时） */
  setEnabled(flag) {
    this._enabled = flag;
  }

  _onKeyDown(e) {
    if (!this._enabled) return;
    const action = KEY_MAP[e.code];
    if (!action) return;
    e.preventDefault();
    // 全场景通用音效：方向/区域切换=UI 选择音；Enter 确认=tap/enter 音。
    if (action === 'confirm') audio.play('tapEnter');
    else if (UI_ACTIONS.has(action)) audio.play('ui');
    if (this._handler) this._handler(action, e);
  }
}

// 单例导出
export const input = new InputManager();
