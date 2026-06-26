/**
 * StubScene —— 待开发场景占位
 *
 * "查看菜谱"、"烹饪界面" 等后续要做的界面，目前用本占位场景顶上，
 * 保证导航链路完整、可来回跳转。后续把它替换成真正的场景类即可。
 *
 * 用法（在 main.js 中）：
 *   sm.register('recipe', makeStub('查看菜谱', 'menu'));
 *   sm.register('cooking', makeStub('烹饪界面（开发中）', 'level-select'));
 *
 * 导航：任意键 / Enter 返回指定场景。
 */
import { Scene } from '../core/Scene.js';

export function makeStub(title, backTo) {
  return class StubScene extends Scene {
    render() {
      const root = document.createElement('div');
      root.className = 'stub-scene';

      // 若携带菜品参数，展示一下，证明数据已正确传入
      const dishInfo =
        this.params && this.params.dish
          ? `<div class="stub-scene__dish">已选菜品：${this.params.dish.name}</div>`
          : '';

      root.innerHTML = `
        <div class="stub-scene__panel">
          <div class="stub-scene__title">${title}</div>
          ${dishInfo}
          <div class="stub-scene__tip">此模块开发中 · 预留接口已就绪</div>
          <div class="stub-scene__hint">按 <b>Enter</b> 或 <b>S</b> 返回</div>
        </div>
      `;
      return root;
    }

    onInput(action) {
      if (action === 'confirm' || action === 'back' || action === 'down') {
        this.manager.go(backTo);
      }
    }
  };
}
