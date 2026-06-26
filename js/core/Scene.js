/**
 * Scene —— 所有场景的基类
 * 后续每个界面（开始界面 / 关卡选择 / 烹饪界面 / 菜谱详情…）都继承它。
 *
 * 生命周期：
 *   enter(params)  进入场景：渲染 DOM、注册输入、播放入场动画
 *   exit()         离开场景：清理 DOM、解绑事件
 *   onInput(action) 接收语义动作 up/down/left/right/confirm/back
 *
 * 约定：
 *   - 子类实现 render() 返回该场景的根 DOM 元素
 *   - 子类实现 onInput(action) 处理导航
 *   - 通过 this.manager 访问场景管理器进行跳转
 */
export class Scene {
  constructor(manager) {
    this.manager = manager;
    this.root = null;       // 场景根元素
    this.name = 'scene';    // 子类覆盖
  }

  /** 子类必须实现：构建并返回根 DOM 元素 */
  render() {
    throw new Error(`${this.name}: render() 未实现`);
  }

  /** 子类必须实现：处理语义动作 */
  onInput(_action) {}

  /** 进入场景 */
  enter(params = {}) {
    this.params = params;
    this.root = this.render();
    this.root.classList.add('scene', 'scene--enter');
    this.manager.sceneRoot.appendChild(this.root);
    // 触发入场动画
    requestAnimationFrame(() => {
      this.root.classList.remove('scene--enter');
    });
    this.onEnter(params);
  }

  /** 子类可选：进入后的额外逻辑（如默认选中项） */
  onEnter(_params) {}

  /** 离开场景 */
  exit() {
    this.onExit();
    if (this.root && this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
    this.root = null;
  }

  /** 子类可选：离开前的清理 */
  onExit() {}
}
