/**
 * LevelSelectScene —— 关卡选择界面
 * 俯视视角，中央菜品卡片 + 两侧古典箭头（仅作视觉指示），背景模糊相邻菜品。
 *
 * 导航（本次修正）：
 *   A / D    直接切换上一道 / 下一道菜（不再是聚焦左右按钮）
 *   Enter / 👆点击   进入当前菜品关卡
 *   S        返回主菜单
 *
 * 仅展示可玩菜品（dishes.playable）。首次进入关卡时询问是否看教程。
 */
import { Scene } from '../core/Scene.js';
import { setHint } from '../core/hud.js';
import { attachTapConfirm } from '../core/gesture.js';
import { getPlayableDishes } from '../data/dishes.js';
import { applyImage, applyDishImage } from '../core/placeholder.js';
import { hasEverPlayed, isTutorialDone } from '../core/progress.js';

const DISHES = getPlayableDishes();

export class LevelSelectScene extends Scene {
  constructor(manager) {
    super(manager);
    this.current = 0;
    this._confirmOpen = false;
  }

  render() {
    const root = document.createElement('div');
    root.className = 'level-scene';
    root.innerHTML = `
      <div class="cook-back" data-back>‹ 返回 (S / Esc)</div>
      <div class="level-header">选择菜品</div>

      <div class="carousel">
        <div class="carousel__bg carousel__bg--left"></div>
        <div class="carousel__bg carousel__bg--right"></div>

        <div class="arrow-btn arrow-btn--left" data-arrow="left"><span class="arrow-btn__icon">‹</span></div>

        <div class="dish-card" data-focus="card">
          <div class="dish-card__plate"><div class="dish-card__img"></div></div>
          <div class="dish-card__name"></div>
          <div class="dish-card__name-en"></div>
          <div class="dish-card__meta"><span class="dish-card__difficulty"></span></div>
        </div>

        <div class="arrow-btn arrow-btn--right" data-arrow="right"><span class="arrow-btn__icon">›</span></div>
      </div>

      <div class="carousel__dots"></div>

      <!-- 首次教程询问弹窗 -->
      <div class="confirm-mask" data-tutmask hidden>
        <div class="confirm-card">
          <div class="confirm-card__title">第一次来下厨？</div>
          <div class="confirm-card__text">要先看看新手教程，学一学手势怎么用吗？</div>
          <div class="confirm-card__btns">
            <div class="confirm-btn is-focused" data-tut-yes>好的，教我</div>
            <div class="confirm-btn" data-tut-no>直接开始</div>
          </div>
          <div class="confirm-card__hint">A/D 选择 · Enter/👆点击 确认</div>
        </div>
      </div>
    `;

    this._cardEl = root.querySelector('.dish-card');
    this._imgEl = root.querySelector('.dish-card__img');
    this._nameEl = root.querySelector('.dish-card__name');
    this._nameEnEl = root.querySelector('.dish-card__name-en');
    this._diffEl = root.querySelector('.dish-card__difficulty');
    this._leftEl = root.querySelector('.arrow-btn--left');
    this._rightEl = root.querySelector('.arrow-btn--right');
    this._bgLeftEl = root.querySelector('.carousel__bg--left');
    this._bgRightEl = root.querySelector('.carousel__bg--right');
    this._dotsEl = root.querySelector('.carousel__dots');
    this._tutMask = root.querySelector('[data-tutmask]');
    this._tutYes = root.querySelector('[data-tut-yes]');
    this._tutNo = root.querySelector('[data-tut-no]');

    this._buildDots();
    return root;
  }

  onEnter(params) {
    if (params && typeof params.index === 'number') this.current = params.index;
    this._renderDish(false);
    this._cardEl.classList.add('is-focused');
    setHint([
      { key: 'A / D', label: '切换菜品' },
      { key: 'Enter / 👆点击', label: '开始制作' },
      { key: 'S', label: '返回' },
    ]);
    this._detachTap = attachTapConfirm(this);
  }

  onExit() {
    setHint([]);
    if (this._detachTap) this._detachTap();
  }

  _buildDots() {
    this._dotsEl.innerHTML = '';
    this._dotEls = DISHES.map(() => {
      const d = document.createElement('span');
      d.className = 'dot';
      this._dotsEl.appendChild(d);
      return d;
    });
  }

  _renderDish(animate = true) {
    const dish = DISHES[this.current];
    const prev = DISHES[(this.current - 1 + DISHES.length) % DISHES.length];
    const next = DISHES[(this.current + 1) % DISHES.length];
    // 主卡片成品图：按图片内容包围盒等比铺满盘内圆(196px)，居中不偏移
    applyDishImage(this._imgEl, dish.image, dish.name, 196);
    this._nameEl.textContent = dish.name;
    this._nameEnEl.textContent = dish.nameEn || '';
    this._diffEl.textContent = '难度 ' + '★'.repeat(dish.difficulty) + '☆'.repeat(5 - dish.difficulty);
    applyImage(this._bgLeftEl, prev.image, prev.name);
    applyImage(this._bgRightEl, next.image, next.name);
    this._dotEls.forEach((d, i) => d.classList.toggle('is-active', i === this.current));
    if (animate) {
      this._cardEl.classList.remove('dish-card--pop');
      void this._cardEl.offsetWidth;
      this._cardEl.classList.add('dish-card--pop');
    }
  }

  _prev() { this.current = (this.current - 1 + DISHES.length) % DISHES.length; this._renderDish(); this._flash(this._leftEl); }
  _next() { this.current = (this.current + 1) % DISHES.length; this._renderDish(); this._flash(this._rightEl); }

  _flash(el) {
    el.classList.add('is-pressed');
    setTimeout(() => el && el.classList.remove('is-pressed'), 150);
  }

  onInput(action) {
    if (this._confirmOpen) { this._onTutInput(action); return; }
    switch (action) {
      case 'left': this._prev(); break;
      case 'right': this._next(); break;
      case 'confirm': this._enterLevel(); break;
      case 'down': case 'back': this.manager.go('menu'); break;
    }
  }

  _enterLevel() {
    const dish = DISHES[this.current];
    this._flash(this._cardEl);
    // 首次游玩 + 没看过教程 → 弹询问
    if (!hasEverPlayed() && !isTutorialDone()) {
      this._pendingDish = dish;
      this._openTut();
    } else {
      this.manager.go('cooking', { dish });
    }
  }

  // 首次教程询问
  _openTut() {
    this._confirmOpen = true;
    this._tutChoice = 0;
    this._tutMask.hidden = false;
    requestAnimationFrame(() => this._tutMask.classList.add('is-show'));
    this._renderTutFocus();
  }
  _renderTutFocus() {
    this._tutYes.classList.toggle('is-focused', this._tutChoice === 0);
    this._tutNo.classList.toggle('is-focused', this._tutChoice === 1);
  }
  _onTutInput(action) {
    switch (action) {
      case 'left': case 'right': case 'up': case 'down':
        this._tutChoice = this._tutChoice === 0 ? 1 : 0; this._renderTutFocus(); break;
      case 'confirm':
        this._confirmOpen = false;
        this._tutMask.classList.remove('is-show');
        if (this._tutChoice === 0) this.manager.go('tutorial', { next: 'cooking', dish: this._pendingDish });
        else this.manager.go('cooking', { dish: this._pendingDish });
        break;
      case 'back':
        this._confirmOpen = false;
        this._tutMask.classList.remove('is-show');
        setTimeout(() => { if (this._tutMask) this._tutMask.hidden = true; }, 200);
        break;
    }
  }
}
