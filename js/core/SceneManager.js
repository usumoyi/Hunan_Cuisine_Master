/**
 * SceneManager —— 场景管理器（场景栈/路由）
 * 负责注册场景、切换场景，并把全局输入转发给当前激活场景。
 *
 * 用法：
 *   const sm = new SceneManager(rootEl);
 *   sm.register('menu', MenuScene);
 *   sm.register('level-select', LevelSelectScene);
 *   sm.go('menu');
 *
 * 后续扩展：
 *   - 只需 register 一个新场景类即可加入新界面
 *   - go(name, params) 可携带参数（如把选中的菜品传给烹饪场景）
 */
import { input } from './InputManager.js';
import { audio } from './audio.js';

export class SceneManager {
  constructor(sceneRoot) {
    this.sceneRoot = sceneRoot;
    this._registry = new Map();   // name -> SceneClass
    this._current = null;
    this._currentName = null;

    // 把全局输入接入当前场景
    input.setHandler((action, e) => {
      if (this._current) this._current.onInput(action, e);
    });
  }

  /** 注册场景类 */
  register(name, SceneClass) {
    this._registry.set(name, SceneClass);
    return this;
  }

  /** 切换场景，可携带参数 */
  go(name, params = {}) {
    const SceneClass = this._registry.get(name);
    if (!SceneClass) {
      console.error(`[SceneManager] 未注册的场景: ${name}`);
      return;
    }
    // 退出旧场景
    if (this._current) this._current.exit();
    // 切换 BGM：厨房场景(备菜区/烹饪区)用 Background_kitchen，其余全部场景用 Background_menu。
    audio.setBgm(name === 'cooking' ? 'bgmKitchen' : 'bgmMenu');
    // 进入新场景
    this._current = new SceneClass(this);
    this._currentName = name;
    this._current.name = name;
    this._current.enter(params);
  }

  get currentName() {
    return this._currentName;
  }
}
