/**
 * RecipeScene —— 查看菜谱界面
 *
 * 布局（本次修正）：
 *   - 返回键固定在左上角。
 *   - 首屏 / 列表顶部展示湘菜整体介绍。
 *   - 左侧菜品列表：playable 的标"可制作"徽标（已实现关卡），其余仅科普。
 *   - 右侧详情：菜品科普长介绍 + 制作流程（可制作的才显示步骤）。
 *
 * 导航：W/S 选择条目；Enter/👆点击 →（可制作）进入关卡 /（科普）无动作。
 */
import { Scene } from '../core/Scene.js';
import { setHint } from '../core/hud.js';
import { attachTapConfirm } from '../core/gesture.js';
import { DISHES, CUISINE_INTRO } from '../data/dishes.js';
import { getLevel } from '../data/levels.js';
import { applyDishImage } from '../core/placeholder.js';
import { isCleared } from '../core/progress.js';

export class RecipeScene extends Scene {
  constructor(manager) {
    super(manager);
    // 条目：[菜谱总览] + 各菜品
    this.items = [{ type: 'intro' }, ...DISHES.map((d) => ({ type: 'dish', dish: d }))];
    this.index = 0;
  }

  render() {
    const root = document.createElement('div');
    root.className = 'recipe-scene';
    root.innerHTML = `
      <div class="cook-back" data-back>‹ 返回主菜单 (Esc)</div>
      <div class="recipe-header"><span class="recipe-header__deco">❖</span> 湘 菜 谱 <span class="recipe-header__deco">❖</span></div>
      <div class="recipe-body">
        <div class="recipe-list" data-list></div>
        <div class="recipe-detail" data-detail></div>
      </div>
      <div class="recipe-footer">
        <span class="recipe-key"><b>W / S</b> 浏览</span>
        <span class="recipe-key"><b>Enter / 👆点击</b> 确认 / 开始制作</span>
        <span class="recipe-key"><b>Esc</b> 返回</span>
      </div>
    `;
    this._listEl = root.querySelector('[data-list]');
    this._detailEl = root.querySelector('[data-detail]');

    this._itemEls = this.items.map((it) => {
      const el = document.createElement('div');
      if (it.type === 'intro') {
        el.className = 'recipe-item recipe-item--intro';
        el.innerHTML = `<div class="recipe-item__name">📖 湘菜总览</div>`;
      } else {
        const playable = it.dish.playable;
        el.className = 'recipe-item';
        el.innerHTML = `
          <div class="recipe-item__thumb"></div>
          <div class="recipe-item__meta">
            <div class="recipe-item__name">${it.dish.name}</div>
            <div class="recipe-item__tag ${playable ? 'is-playable' : 'is-info'}">${playable ? '可制作' : '科普'}</div>
          </div>
        `;
        applyDishImage(el.querySelector('.recipe-item__thumb'), it.dish.image, it.dish.name, 56, 0.06);
      }
      this._listEl.appendChild(el);
      return el;
    });
    return root;
  }

  onEnter() {
    this.index = 0;
    this._updateFocus();
    this._renderDetail();
    setHint([
      { key: 'W / S', label: '浏览' },
      { key: 'Enter / 👆点击', label: '确认（开始制作）' },
      { key: 'Esc', label: '返回' },
    ]);
    this._detachTap = attachTapConfirm(this);
  }

  onExit() {
    setHint([]);
    if (this._detachTap) this._detachTap();
  }

  _updateFocus() {
    this._itemEls.forEach((el, i) => el.classList.toggle('is-focused', i === this.index));
    const curEl = this._itemEls[this.index];
    if (curEl) curEl.scrollIntoView({ block: 'nearest' });
  }

  _renderDetail() {
    const it = this.items[this.index];
    if (it.type === 'intro') {
      this._detailEl.classList.add('is-intro');
      this._detailEl.innerHTML = `
        <div class="recipe-intro">
          <div class="recipe-intro__title">${CUISINE_INTRO.title}</div>
          <div class="recipe-intro__rule"></div>
          <div class="recipe-intro__text">${CUISINE_INTRO.text}</div>
          <div class="recipe-intro__tip">👈 左侧选择菜品查看详情，标有「可制作」的可立即开始制作。</div>
        </div>`;
      return;
    }
    this._detailEl.classList.remove('is-intro');
    const dish = it.dish;
    const cleared = isCleared(dish.id);

    // 所需食材：用菜品的 ingredients 文本；可按「，、」粗切成标签碎片增强图文感
    const ingText = dish.ingredients || '';

    // 制作步骤：优先用菜谱权威文字步骤(recipeSteps)；缺失时回退关卡操作步骤
    let steps = dish.recipeSteps && dish.recipeSteps.length ? dish.recipeSteps : null;
    let stepsHtml = '';
    if (steps) {
      stepsHtml = steps
        .map((s, i) => `
          <li class="rstep">
            <span class="rstep__no">${i + 1}</span>
            <span class="rstep__text">${s}</span>
          </li>`)
        .join('');
    } else if (dish.playable) {
      const level = getLevel(dish.id);
      stepsHtml = level.steps
        .map((s, i) => `
          <li class="rstep">
            <span class="rstep__no">${i + 1}</span>
            <span class="rstep__text">${s.text}</span>
          </li>`)
        .join('');
    }

    const badge = dish.playable
      ? `<span class="recipe-detail__badge ${cleared ? 'is-cleared' : 'is-playable'}">${cleared ? '✓ 已通关' : '可制作'}</span>`
      : `<span class="recipe-detail__badge is-info">科普</span>`;
    const cta = dish.playable
      ? `<div class="recipe-detail__cta">按 Enter / 👆点击 开始制作这道菜</div>`
      : `<div class="recipe-detail__cta is-soon">🍽️ 该菜品暂未开放制作，敬请期待</div>`;

    this._detailEl.innerHTML = `
      <div class="recipe-detail__scroll">
        <div class="recipe-detail__title">
          <span class="recipe-detail__deco">❖</span>
          <span class="recipe-detail__name">${dish.name}</span>
          ${badge}
          <span class="recipe-detail__deco">❖</span>
        </div>
        <div class="recipe-detail__en">${dish.nameEn || ''} · 难度 ${'★'.repeat(dish.difficulty)}${'☆'.repeat(5 - dish.difficulty)}</div>

        <div class="recipe-detail__top">
          <div class="recipe-detail__plate"><div class="recipe-detail__img" data-img></div></div>
          <div class="recipe-detail__introbox">
            <div class="recipe-sec__label">菜品介绍</div>
            <div class="recipe-detail__intro">${dish.intro || dish.desc || ''}</div>
          </div>
        </div>

        <div class="recipe-sec">
          <div class="recipe-sec__label">所需食材</div>
          <div class="recipe-detail__ing">${ingText}</div>
        </div>

        <div class="recipe-sec">
          <div class="recipe-sec__label">制作步骤</div>
          <ol class="recipe-steps">${stepsHtml}</ol>
        </div>

        ${cta}
      </div>
    `;
    // 盘内圆图 150px：必须与 .recipe-detail__img 的实际尺寸一致，否则内容会偏移
    applyDishImage(this._detailEl.querySelector('[data-img]'), dish.image, dish.name, 150);
  }

  onInput(action) {
    switch (action) {
      case 'up': case 'left':
        this.index = (this.index - 1 + this.items.length) % this.items.length;
        this._updateFocus(); this._renderDetail(); break;
      case 'down': case 'right':
        this.index = (this.index + 1) % this.items.length;
        this._updateFocus(); this._renderDetail(); break;
      case 'confirm': this._confirm(); break;
      case 'back': this.manager.go('menu'); break;
    }
  }

  _confirm() {
    const it = this.items[this.index];
    if (it.type === 'dish' && it.dish.playable) {
      this.manager.go('cooking', { dish: it.dish });
    }
    // 科普条目 / 总览：确认无动作（也可考虑返回，但保持停留）
  }
}
