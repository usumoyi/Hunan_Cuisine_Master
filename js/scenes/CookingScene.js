/**
 * CookingScene —— 游戏主界面（备菜区 + 烹饪区）· v3
 *
 * 布局（修复"切换重复出现腌肉/料汁"）：
 *   所有工位渲染到一条【世界长卷】(宽 1800) 里，只渲染一份。
 *   备菜区视图 = translateX(0) 看 [0,1000]；烹饪区视图 = translateX(-800) 看 [800,1800]。
 *   共享碗(备好的菜×3/腌肉/料汁) 处在重合区，两视图都能看到同一份。
 *
 * 导航：1 备菜区 / 2 烹饪区；WASD 选当前视图内工位（默认砧板/锅）。
 * 判定（无阈值）：在正确工位，最高概率手势==所需手势，保持动作时长即完成；进度只增不退。
 * 状态清零：完成一步 / 切区 / 进新关卡 reset。
 * 炒制阶段：到达 cookStart 前的最后一步后，进入 20s 炒制，随机弹"颠锅"音游提示；
 *           20s 结束任务清单走到"上菜"。颠锅不在任务清单。
 * 共享碗 fill/empty：步骤的 fills/empties 切换碗的"已盛装/已取空"视觉。
 */
import { Scene } from '../core/Scene.js';
import { setHint } from '../core/hud.js';
import { WORLD_STATIONS, navigableStations, getStation, DEFAULT_FOCUS, AREA_OFFSET } from '../data/stations.js';
import { getLevel, ACTIONS, ACTION_DURATION, COOK_PHASE_MS } from '../data/levels.js';
import { applyImage, applyDishImage } from '../core/placeholder.js';
import { fitImageToBox } from '../core/imagefit.js';
import { gesture } from '../core/gesture.js';
import { ACTION_TO_GESTURE } from '../core/GestureManager.js';
import { markCleared } from '../core/progress.js';
import { getPlayableDishes } from '../data/dishes.js';
import { playChop, playStir, playPour, playPourSeq, playPound, cookLayers } from '../core/cookfx.js';
import { img, IMG } from '../data/assets.js';
import { audio } from '../core/audio.js';

const AREA_LABEL = { prep: '备菜区', cook: '烹饪区' };
const IDLE_HINT_MS = 5000;
const TOAST_MS = 2200;   // 提示弹窗停留时长：动作完成后尽快消失，避免遮挡后续操作
const TOSS_WINDOW_MS = 5000;   // 颠锅提示的限时（音游式，5 秒消失）

export class CookingScene extends Scene {
  constructor(manager) {
    super(manager);
    this.area = 'prep';
    this.focusId = null;
    this.stepIndex = 0;
    this.done = false;
    this._stationEls = {};       // id -> el（世界里唯一）
    this._holdAccum = 0;         // 已累计的匹配时长(ms)，断开不清零（进度条不回退）
    this._lastMatchTs = 0;       // 上一帧匹配的时间戳，用于累加增量
    this._enterAt = 0;
    this._tickTimer = null;
    this._unsub = null;
    // 防"刚切区/刚完成上一步就用残留手势瞬间误判完成"：要求先离开目标手势一次再重新做
    this._needRearm = false;
    // 错误工位提示：累计满 3s 才提示一次"不是这个工位"
    this._wrongWarned = false;
    // 完成结算界面的按钮选择
    this._finishChoice = 0;
    // 炒制阶段
    this._cooking = false;
    this._cookEndAt = 0;
    this._tossActive = false;
    this._tossDeadline = 0;
    this._nextTossAt = 0;
    this._tossRemaining = 0;   // 本次炒制还剩几次颠锅
  }

  render() {
    const dish = (this.params && this.params.dish) || { id: 'larou', name: '辣椒炒肉' };
    this.level = getLevel(dish.id);
    this.dishId = this.level.id;
    this.dishName = this.level.name || dish.name;
    // 选关用的成品图，上菜成功弹窗复用，保证一致；retry/next 未传 image 时按 id 从菜品表回查
    this.dishImage = dish.image || (getPlayableDishes().find((d) => d.id === this.dishId) || {}).image || '';
    this.steps = this.level.steps.map((s) => ({ ...s }));
    this.cookStart = typeof this.level.cookStart === 'number' ? this.level.cookStart : -1;

    const root = document.createElement('div');
    root.className = 'cook-scene';
    root.innerHTML = `
      <div class="cook-back" data-back>‹ 返回 (Esc)</div>
      <div class="cook-plaque"><span class="cook-plaque__text" data-plaque>备菜区</span></div>

      <div class="area-tabs">
        <div class="area-tab" data-tab="prep"><span class="area-tab__key">1</span>备菜区</div>
        <div class="area-tab" data-tab="cook"><span class="area-tab__key">2</span>烹饪区</div>
      </div>

      <!-- 世界长卷：所有工位渲染一份，整体平移 -->
      <div class="cook-world-wrap">
        <div class="cook-world" data-world></div>
      </div>

      <div class="scroll-panel">
        <div class="scroll-panel__title">目前执行的动作</div>
        <div class="action-box" data-ghud>
          <div class="action-box__need">需要：<b data-gneed>—</b></div>
          <div class="action-box__cur">识别中：<span data-gcur>—</span></div>
          <div class="gesture-hold"><div class="gesture-hold__fill" data-ghold></div></div>
          <div class="action-box__idle" data-gidle hidden></div>
        </div>
        <div class="scroll-panel__legend">
          <span class="legend-dot legend-dot--blue"></span>蓝光=该去的工位
          <span class="legend-dot legend-dot--gold"></span>金框=已选中
        </div>
        <div class="scroll-panel__subtitle">任务清单</div>
        <div class="scroll-panel__dish" data-dishname></div>
        <ol class="task-list" data-tasklist></ol>
      </div>

      <!-- 炒制阶段：锅上方的颠锅音游提示 + 炒制倒计时 -->
      <div class="cook-phase" data-cookphase hidden>
        <div class="cook-phase__timer">炒制中 <b data-cooktimer>20</b>s</div>
        <div class="toss-prompt" data-tossprompt hidden>
          <div class="toss-prompt__label">🔥 颠锅！做出颠锅手势</div>
          <div class="toss-prompt__bar"><div class="toss-prompt__fill" data-tossfill></div></div>
        </div>
      </div>

      <div class="cook-toast" data-toast></div>

      <div class="confirm-mask" data-confirmmask hidden>
        <div class="confirm-card">
          <div class="confirm-card__title">确定返回？</div>
          <div class="confirm-card__text">当前关卡进度不会被保存。</div>
          <div class="confirm-card__btns">
            <div class="confirm-btn is-focused" data-confirm-yes>确定返回</div>
            <div class="confirm-btn" data-confirm-no>继续游戏</div>
          </div>
          <div class="confirm-card__hint">A/D 选择 · Enter/👆点击 确认</div>
        </div>
      </div>

      <div class="finish-mask" data-finish hidden>
        <div class="finish-card">
          <div class="finish-card__plate"><div class="finish-card__img" data-finishimg></div></div>
          <div class="finish-card__title">🎉 上菜成功！</div>
          <div class="finish-card__dish" data-finishdish></div>
          <div class="finish-card__btns">
            <div class="finish-btn" data-finishbtn="home">🏠 回到主页</div>
            <div class="finish-btn" data-finishbtn="retry">🔄 再炒一次</div>
            <div class="finish-btn" data-finishbtn="next">➡️ 下一关</div>
          </div>
          <div class="finish-card__hint">A / D 选择 · Enter / 👆点击 确认</div>
        </div>
      </div>
    `;

    this._worldEl = root.querySelector('[data-world]');
    this._plaqueEl = root.querySelector('[data-plaque]');
    this._taskListEl = root.querySelector('[data-tasklist]');
    this._dishNameEl = root.querySelector('[data-dishname]');
    this._toastEl = root.querySelector('[data-toast]');
    this._finishEl = root.querySelector('[data-finish]');
    this._finishImg = root.querySelector('[data-finishimg]');
    this._finishDish = root.querySelector('[data-finishdish]');
    this._finishBtns = Array.from(root.querySelectorAll('[data-finishbtn]'));
    this._backEl = root.querySelector('[data-back]');
    this._tabEls = { prep: root.querySelector('[data-tab="prep"]'), cook: root.querySelector('[data-tab="cook"]') };
    this._gNeed = root.querySelector('[data-gneed]');
    this._gCur = root.querySelector('[data-gcur]');
    this._gHold = root.querySelector('[data-ghold]');
    this._gIdle = root.querySelector('[data-gidle]');
    this._confirmMask = root.querySelector('[data-confirmmask]');
    this._confirmYes = root.querySelector('[data-confirm-yes]');
    this._confirmNo = root.querySelector('[data-confirm-no]');
    this._cookPhaseEl = root.querySelector('[data-cookphase]');
    this._cookTimerEl = root.querySelector('[data-cooktimer]');
    this._tossPromptEl = root.querySelector('[data-tossprompt]');
    this._tossFillEl = root.querySelector('[data-tossfill]');

    this._buildWorld();
    this._renderTaskList();
    this._dishNameEl.textContent = `《${this.dishName}》`;
    this._rootEl = root;
    return root;
  }

  /** 渲染整条世界长卷的所有工位（唯一一份） */
  _buildWorld() {
    WORLD_STATIONS.forEach((st) => {
      const el = document.createElement('div');
      el.className = 'station st-' + (st.kind || 'tool')
        + ' shape-' + (st.shape || 'rect')
        + (st.big ? ' station--big' : '')
        + (st.empty ? ' station--empty' : '')
        + (st.deco ? ' station--deco' : '');
      el.dataset.id = st.id;
      el.style.left = st.x + 'px';
      el.style.top = st.y + 'px';
      el.style.width = st.w + 'px';
      el.style.height = st.h + 'px';

      let inner = '';
      if (st.bottles) {
        const chip = st.chipShape === 'round' ? ' bottle--round' : '';
        inner = `<div class="station__bottles">${st.bottles.map((b) => {
          const item = typeof b === 'string' ? { label: b, image: '' } : b;
          const label = item.label || '';
          const cls = `bottle${chip}${item.image ? ' bottle--img' : ''}`;
          const imgAttr = item.image ? ` data-bottle-image="${item.image}"` : '';
          return `<span class="${cls}" title="${label}" aria-label="${label}"${imgAttr}>${item.image ? '' : label}</span>`;
        }).join('')}</div>`;
      } else {
        inner = `<div class="station__img"></div>`;
      }
      // 炒锅手柄（纯装饰，CSS 绘制）
      const handle = st.shape === 'wok' ? `<div class="wok-handle"></div>` : '';
      el.innerHTML = `
        ${handle}
        ${inner}
        <div class="station__name">${st.name || ''}</div>
        <div class="station__fx" data-fx></div>
        <div class="station__hand" data-hand>🖐️</div>
      `;
      if (st.bottles) {
        el.querySelectorAll('.bottle[data-bottle-image]').forEach((bottleEl) => {
          const src = bottleEl.dataset.bottleImage;
          const label = bottleEl.getAttribute('aria-label') || '';
          const boxW = bottleEl.classList.contains('bottle--round') ? 52 : 44;
          const boxH = bottleEl.classList.contains('bottle--round') ? 52 : 54;
          fitImageToBox(bottleEl, src, boxW, boxH, { pad: 0.04 }).then((ok) => {
            if (!ok) {
              bottleEl.classList.remove('bottle--img');
              bottleEl.textContent = label;
              bottleEl.removeAttribute('data-bottle-image');
            }
          });
        });
      } else {
        const imgEl = el.querySelector('.station__img');
        applyImage(imgEl, '', st.icon);            // 先占位（加载中 / 无图时回退）
        if (st.image) {
          // 物体精准对齐占位框；仅加载成功才切到「图片模式」(去方框 + 轮廓发光)
          fitImageToBox(imgEl, st.image, st.w, st.h).then((ok) => {
            if (ok) el.classList.add('station--img');
          });
        }
        // 食材篮内的「真实食材」叠加层：篮子(image)打底，食材(food/foods)居中按比例缩放，
        //   模拟食材摆在篮子里的俯视效果。
        //   关键：foodEl 铺满整个工位框(inset:0)，用 pad 把食材等比缩小并【居中】，
        //   不能给 fitImageToBox 传更小的盒子尺寸——那样定位会算到左上角。
        //   并排多食材用 foods=[{img,scale,dx,dy}]，dx/dy 为相对篮宽/高的偏移%(transform 平移)。
        const foodList = st.foods
          ? st.foods
          : (st.food ? [{ img: st.food, scale: st.foodScale, dx: 0, dy: 0, onDark: st.foodOnDark }] : []);
        foodList.forEach((fd) => {
          const foodEl = document.createElement('div');
          foodEl.className = 'station__food' + (fd.onDark ? ' station__food--deblack' : '');
          // 篮内并排：相对篮宽/高做平移(叠加在 CSS 默认 translateY(-6%) 之上)
          const tx = fd.dx || 0, ty = (fd.dy || 0) - 6;
          foodEl.style.transform = `translate(${tx}%, ${ty}%)`;
          el.appendChild(foodEl);
          const scale = fd.scale || 0.6;
          const pad = Math.max(0, Math.min(0.3, (1 - scale) / 2));
          fitImageToBox(foodEl, fd.img, st.w, st.h, { pad }).then((ok) => {
            if (!ok) foodEl.remove();
          });
        });
      }

      // 共享碗：默认空态
      if (st.kind === 'shared') {
        el.classList.add('is-bowl', st.slotState === 'filled' ? 'is-filled' : 'is-empty');
      }
      this._worldEl.appendChild(el);
      this._stationEls[st.id] = el;
    });
  }

  _renderTaskList() {
    this._taskListEl.innerHTML = '';
    this._taskEls = this.steps.map((step) => {
      const li = document.createElement('li');
      li.className = 'task-item';
      const act = ACTIONS[step.action] || { icon: '•' };
      li.innerHTML = `
        <span class="task-item__check">○</span>
        <span class="task-item__area">[${AREA_LABEL[step.area]}]</span>
        <span class="task-item__text">${step.text}</span>
        <span class="task-item__act">${act.icon}</span>
      `;
      this._taskListEl.appendChild(li);
      return li;
    });
    this._refreshTaskList();
  }

  onEnter() {
    gesture.reset();
    this.area = this.steps[0].area;
    this.stepIndex = 0;
    this.done = false;
    this._cooking = false;
    this._needRearm = false;
    this._wrongWarned = false;
    this._resetHold();
    this._cookPhaseEl.hidden = true;
    // 炒制锅铲素材 + 清理上一局可能残留的炒制图层
    cookLayers.setSpatula(img(IMG.spatula));
    const wokEl0 = this._stationEls['wok'];
    if (wokEl0) cookLayers.clear(wokEl0);
    // 关卡初始预置共享碗内容（如擂辣椒皮蛋：料汁碗自带料汁）
    if (this.level.initBowls) {
      this.level.initBowls.forEach((b) => this._setBowl(b.id, true, b.food));
    }
    // 关卡初始炒锅水效（如金钱蛋：开局锅中有水）
    this._clearWokWater();
    if (this.level.initWokWater && wokEl0) {
      const water = document.createElement('div');
      water.className = 'wok-water';
      wokEl0.appendChild(water);
    }
    // 清理上一局可能残留的屏幕悬浮元素
    this._clearFloatItem();
    this._switchArea(this.area, true);
    this._refreshTaskList();
    this._updateHint();
    this._initGesture();
    this._enterAt = performance.now();
    this._tickTimer = setInterval(() => this._tick(), 60);
  }

  onExit() {
    setHint([]);
    if (this._tickTimer) clearInterval(this._tickTimer);
    if (this._unsub) this._unsub();
    if (this._finishTapOff) this._finishTapOff();
    audio.stopAllLoops();   // 离场停掉一切动作循环音（炒制/煮蛋/切/搅/倒等残留）
    const wokEl = this._stationEls && this._stationEls['wok'];
    if (wokEl) cookLayers.clear(wokEl);
    this._clearWokWater();
    this._clearFloatItem();
  }

  /** 移除炒锅水效层 */
  _clearWokWater() {
    const wokEl = this._stationEls && this._stationEls['wok'];
    if (wokEl) wokEl.querySelectorAll('.wok-water').forEach((w) => w.remove());
  }

  /** 屏幕悬浮元素：固定在屏幕(挂 cook-scene 根)，不随世界长卷平移，切区始终可见。 */
  _showFloatItem(imgSrc, opts = {}) {
    if (!imgSrc) return;
    this._clearFloatItem();
    const fl = document.createElement('div');
    fl.className = 'float-item';
    if (opts.size) { fl.style.width = opts.size + 'px'; fl.style.height = opts.size + 'px'; }
    if (opts.top) fl.style.top = opts.top;
    this._rootEl.appendChild(fl);
    const sz = opts.size || 110;
    fitImageToBox(fl, imgSrc, sz, sz, { pad: 0 }).then((ok) => {
      if (!ok) { fl.remove(); return; }
      fl.classList.add('is-spawn');
    });
    this._floatItem = fl;
  }

  /** 悬浮元素飞向炒锅后消失（屏幕坐标）。返回 Promise。 */
  _floatItemToWok() {
    const fl = this._floatItem;
    if (!fl) return Promise.resolve();
    // 炒锅在烹饪视图内的大致屏幕位置：世界 x1230 → 烹饪视图 screen x≈430，y≈290+64
    const wrap = this._rootEl.querySelector('.cook-world-wrap');
    const wrapRect = wrap ? wrap.getBoundingClientRect() : { left: 0, top: 0 };
    const wokScreenX = 1230 + AREA_OFFSET.cook;   // 世界x + 平移 = 视图内x
    const wokScreenY = 290 + 64;                  // 锅中心y + 顶部偏移
    const flRect = fl.getBoundingClientRect();
    const curX = flRect.left + flRect.width / 2 - wrapRect.left;
    const curY = flRect.top + flRect.height / 2 - wrapRect.top;
    fl.style.setProperty('--tx', (wokScreenX - curX) + 'px');
    fl.style.setProperty('--ty', (wokScreenY - curY) + 'px');
    fl.classList.remove('is-spawn');
    void fl.offsetWidth;
    fl.classList.add('is-toWok');
    return new Promise((res) => setTimeout(() => { this._clearFloatItem(); res(); }, 720));
  }

  _clearFloatItem() {
    if (this._rootEl) this._rootEl.querySelectorAll('.float-item').forEach((f) => f.remove());
    this._floatItem = null;
  }

  async _initGesture() {
    this._unsub = gesture.subscribe((type) => {
      if (type === 'state') {
        this._gCur.textContent = gesture.handPresent ? (gesture.stable === '__none__' ? '识别中…' : gesture.stable) : '未检测到手';
      }
    });
    await gesture.ensureStarted('./model.onnx');
    this._updateHint();
    this._updateGestureNeed();
  }

  // ---------------- 主循环 ----------------
  _tick() {
    if (this.done || this._confirmOpen) return;

    // 炒制阶段：倒计时 + 随机颠锅音游
    if (this._cooking) { this._tickCooking(); return; }

    const step = this._curStep();
    if (!step) return;
    const need = ACTION_TO_GESTURE[step.action];
    const positioned = step.area === this.area && this.focusId === step.station;

    if (positioned) {
      const idleFor = performance.now() - (this._enterAt || performance.now());
      if (idleFor > IDLE_HINT_MS) this._showIdle(step);
    } else {
      this._hideIdle();
    }

    const matched = gesture.available && gesture.handPresent && gesture.stable === need;

    // 守卫：刚切区/刚完成上一步，要求先"离开"目标手势一次，避免残留手势瞬间误判完成
    if (this._needRearm) {
      if (!matched) this._needRearm = false;   // 已离开 → 解除守卫
      else { this._setStationActive(false); return; }  // 仍保持上一手势 → 不计入
    }

    const now = performance.now();
    if (matched) {
      // 累计时长模型：仅在"连续匹配"的相邻帧之间累加；
      // 手势中途断开不清零累计，断开期间暂停累加，恢复后继续 —— 进度条不回退。
      if (this._lastMatchTs) this._holdAccum += now - this._lastMatchTs;
      this._lastMatchTs = now;

      if (positioned) {
        const duration = ACTION_DURATION[step.action] || 1000;
        const ratio = Math.min(this._holdAccum / duration, 1);
        this._setHold(ratio);
        this._setStationActive(true);
        if (this._holdAccum >= duration) this._completeStep('gesture');
      } else {
        // 错误工位：做对手势也累计，但【不显示进度条】；累计满 3s 才提示一次
        this._setStationActive(false);
        this._setHold(0);
        if (this._holdAccum >= 3000 && !this._wrongWarned) {
          this._wrongWarned = true;
          this._flashFocus(false);
          audio.play('wrong');   // 在错误工位做对手势满 3s → 错误提示音
          if (step.area !== this.area) {
            this._toast(`请先切到「${AREA_LABEL[step.area]}」（按 ${step.area === 'prep' ? '1' : '2'}）`);
          } else {
            this._toast('不是这个工位，换一个试试');
          }
        }
      }
    } else {
      // 手势断开：暂停累加但【保留】已累计进度（不清零、进度条不回退）
      this._lastMatchTs = 0;
      this._setStationActive(false);
    }
  }

  // ---------------- 炒制阶段（20s 内随机 1-2 次颠锅音游） ----------------
  _enterCookPhase() {
    this._cooking = true;
    this._cookEndAt = performance.now() + COOK_PHASE_MS;
    this._tossActive = false;
    // 整个炒制阶段只随机出现 1-2 次颠锅，用完即止（不再一直弹）
    this._tossRemaining = 1 + Math.floor(Math.random() * 2);
    this._scheduleNextToss();
    this._cookPhaseEl.hidden = false;
    this._tossPromptEl.hidden = true;
    this._setHold(0);
    this._gNeed.textContent = '🔥 炒制中…';
    // 炒制弹窗期间锅铲持续翻炒，配合三图层 is-frying 摇摆
    cookLayers.startStir(this._stationEls['wok']);
    // 音效：进入炒菜流程 → stir_fried 循环，直到炒菜完成（_tickCooking 结束时停）
    audio.startLoop('stirFried');
    // 关卡可配置：颠锅时把某炒制层替换为新素材(如金钱蛋鸡蛋层 chopped_eggs→cooking_eggs)
    if (this.level.tossSwap) cookLayers.swapOnToss(this.level.tossSwap.type, this.level.tossSwap.img);
    // 关卡可配置：颠锅时把锅里所有食材合并为一张"炒好的成品"图(如辣椒炒肉)
    if (this.level.tossMerge) cookLayers.mergeOnToss(this.level.tossMerge.img, this.level.tossMerge.scale);
    this._toast('🍳 下锅啦！炒制中，注意随机出现的颠锅～', true);
    this._updateHint();
  }

  _scheduleNextToss() {
    // 颠锅次数用完 → 不再安排
    if (this._tossRemaining <= 0) { this._nextTossAt = Infinity; return; }
    // 距结束需留出一个完整窗口才安排下一次
    const remain = this._cookEndAt - performance.now();
    if (remain < TOSS_WINDOW_MS + 1500) { this._nextTossAt = Infinity; return; }
    this._nextTossAt = performance.now() + 2000 + Math.random() * 4000;
  }

  _tickCooking() {
    const now = performance.now();
    const remainMs = Math.max(0, this._cookEndAt - now);
    this._cookTimerEl.textContent = Math.ceil(remainMs / 1000);

    // 炒制进度（0→1）连续加深锅内三图层颜色，营造"菜逐渐炒熟"
    const cookRatio = 1 - remainMs / COOK_PHASE_MS;
    cookLayers.cookProgress(this._stationEls['wok'], cookRatio);

    if (remainMs <= 0 && !this._tossActive) {
      // 炒制结束 → 任务清单走到"上菜"
      this._cooking = false;
      this._cookPhaseEl.hidden = true;
      cookLayers.stopStir(this._stationEls['wok']);
      audio.stopLoop('stirFried');   // 炒菜完成 → 停炒菜声
      this._needRearm = true;
      this._wrongWarned = false;
      this._resetHold();
      this._enterAt = performance.now();
      this._refreshTaskList();
      this._updateFocus();          // 刷新蓝光：让"装盘上菜"工位(出菜盘)亮蓝光
      this._updateGestureNeed();
      this._updateHint();
      // 进入"装盘上菜"阶段：若关卡配了成品图(platedDish)，把锅里炒好的菜清空
      //   (连同叠加食材/水效)，成品出现在出菜盘 —— 视觉上"菜已盛到盘里"，再点击即上菜。
      //   没配成品图的关卡(如辣椒炒肉)保留锅内炒好的菜，避免锅和盘都空。
      if (this.level.platedDish) {
        const wokEl = this._stationEls['wok'];
        if (wokEl) cookLayers.clear(wokEl);
        this._hideStationFood('wok');
        this._clearWokWater();
        this._showStationFood('plate', this.level.platedDish, { pad: 0.16, slot: 'plated' });
      }
      this._toast('✨ 火候正好，去闪蓝光的【出菜盘】上菜！', true);
      return;
    }

    if (this._tossActive) {
      // 颠锅限时窗口内：识别颠锅手势即成功
      const left = this._tossDeadline - now;
      this._tossFillEl.style.width = Math.max(0, (left / TOSS_WINDOW_MS) * 100) + '%';
      const ok = gesture.available && gesture.handPresent && gesture.stable === '颠锅';
      if (ok) {
        this._tossActive = false;
        this._tossPromptEl.hidden = true;
        this._burstAt('wok', '🎉');
        cookLayers.toss(this._stationEls['wok']);
        this._toast('🔥 颠锅漂亮！', true, 1500);
        this._scheduleNextToss();
      } else if (left <= 0) {
        this._tossActive = false;
        this._tossPromptEl.hidden = true;
        this._toast('颠锅错过了，继续炒～', false, 1500);
        this._scheduleNextToss();
      }
    } else if (now >= this._nextTossAt && this._tossRemaining > 0) {
      // 触发一次颠锅提示（次数 -1）
      this._tossRemaining--;
      this._tossActive = true;
      this._tossDeadline = now + TOSS_WINDOW_MS;
      this._tossPromptEl.hidden = false;
      this._tossFillEl.style.width = '100%';
    }
  }

  _setStationActive(on) {
    const el = this._stationEls[this.focusId];
    if (el) el.classList.toggle('is-acting', on);
  }
  _setHold(ratio) { if (this._gHold) this._gHold.style.width = (ratio * 100) + '%'; }
  /** 清空进度累计（切区/完成步骤/移动选择框时调用），进度条归零重新开始 */
  _resetHold() { this._holdAccum = 0; this._lastMatchTs = 0; this._setHold(0); }

  _showIdle(step) {
    if (!this._gIdle) return;
    const act = ACTIONS[step.action] || {};
    this._gIdle.hidden = false;
    this._gIdle.innerHTML = `💡 试试做出「${act.icon || ''} ${ACTION_TO_GESTURE[step.action]}」手势`;
  }
  _hideIdle() { if (this._gIdle) this._gIdle.hidden = true; }

  _updateGestureNeed() {
    const step = this._curStep();
    if (!step) { this._gNeed.textContent = '—'; return; }
    const need = ACTION_TO_GESTURE[step.action];
    const act = ACTIONS[step.action] || {};
    this._gNeed.textContent = `${act.icon || ''} ${need}`;
  }

  // ---------------- 区域切换（世界平移） ----------------
  _switchArea(area, silent) {
    const changed = area !== this.area;
    this.area = area;
    this._worldEl.style.transform = `translateX(${AREA_OFFSET[area]}px)`;
    this._tabEls.prep.classList.toggle('is-active', area === 'prep');
    this._tabEls.cook.classList.toggle('is-active', area === 'cook');
    this._plaqueEl.textContent = AREA_LABEL[area];

    if (changed) {
      gesture.reset();
      this._needRearm = true;        // 切区后要求重新做手势，避免残留手势瞬间误判
      this._wrongWarned = false;     // 新区域重置错误工位提示
      this._enterAt = performance.now();
      this._resetHold(); this._hideIdle();
      // 玩家已顺利切区：立即清掉"请先切到 XX 区"之类的提示弹窗，不再遮挡
      this._clearToast();
    }
    // 进入某区时选择框落点：
    //   若当前任务的目标工位(蓝光)就在本区，直接把【金框】落在它身上
    //   （这样切区后蓝光工位立刻同时有金框，玩家无需再手动 WASD 去对齐）；
    //   否则回退到该区中央核心工位（备菜区=砧板，烹饪区=炒锅）。
    const step = this._curStep();
    if (step && !this._cooking && step.area === area) {
      this.focusId = step.station;
    } else {
      this.focusId = DEFAULT_FOCUS[area];
    }
    this._updateFocus();
    if (!silent) this._updateHint();
  }

  _updateFocus() {
    const step = this._curStep();
    WORLD_STATIONS.forEach((st) => {
      const el = this._stationEls[st.id];
      if (!el) return;
      const inView = st.areas.includes(this.area);
      el.classList.toggle('is-focused', inView && st.id === this.focusId);
      const isTarget = step && !this._cooking && step.station === st.id && st.areas.includes(step.area);
      el.classList.toggle('is-target', !!isTarget);
    });
    this._resetHold();
    this._enterAt = performance.now();
    this._hideIdle();
  }

  _moveFocus(dir) {
    if (this._cooking) return;
    const stations = navigableStations(this.area);
    const cur = stations.find((s) => s.id === this.focusId) || getStation(this.focusId);
    if (!cur) return;
    let best = null, bestScore = Infinity;
    for (const s of stations) {
      if (s.id === cur.id) continue;
      const dx = s.x - cur.x, dy = s.y - cur.y;
      let primary, cross;
      if (dir === 'left') { if (dx >= -5) continue; primary = -dx; cross = Math.abs(dy); }
      else if (dir === 'right') { if (dx <= 5) continue; primary = dx; cross = Math.abs(dy); }
      else if (dir === 'up') { if (dy >= -5) continue; primary = -dy; cross = Math.abs(dx); }
      else { if (dy <= 5) continue; primary = dy; cross = Math.abs(dx); }
      const score = primary + cross * 1.5;
      if (score < bestScore) { bestScore = score; best = s; }
    }
    if (best) { this.focusId = best.id; this._resetHold(); this._wrongWarned = false; this._updateFocus(); }
  }

  // ---------------- 输入 ----------------
  onInput(action) {
    if (this.done) { this._onFinishInput(action); return; }
    if (this._confirmOpen) { this._onConfirmInput(action); return; }
    switch (action) {
      case 'tab1': this._switchArea('prep'); break;
      case 'tab2': this._switchArea('cook'); break;
      case 'up': case 'left': case 'down': case 'right': this._moveFocus(action); break;
      case 'confirm': this._tryEnter(); break;
      case 'back': this._openConfirm(); break;
    }
  }

  _curStep() { return this.steps[this.stepIndex] || null; }

  /** Enter 后备：炒制阶段=颠锅/跳过；普通=校验区+工位完成 */
  _tryEnter() {
    if (this._cooking) {
      if (this._tossActive) {  // Enter 也能完成颠锅
        this._tossActive = false; this._tossPromptEl.hidden = true;
        this._burstAt('wok', '🎉'); cookLayers.toss(this._stationEls['wok']); this._toast('🔥 颠锅漂亮！', true, 1500); this._scheduleNextToss();
      }
      return;
    }
    const step = this._curStep();
    if (!step) return;
    if (step.area !== this.area) { audio.play('wrong'); this._toast(`请先切到「${AREA_LABEL[step.area]}」（按 ${step.area === 'prep' ? '1' : '2'}）`); return; }
    if (this.focusId !== step.station) { audio.play('wrong'); this._flashFocus(false); this._toast('不是这个工位，换一个试试'); return; }
    this._completeStep('enter');
  }

  _completeStep(source) {
    const step = this._curStep();
    if (!step) return;
    // 音效：完成一个做菜步骤 → reward（上菜 tap 步骤除外，由 success 负责）；
    //   抓取动作额外触发一次 grabbing。
    if (step.action !== 'tap') audio.play('reward');
    if (step.action === 'grabbing') audio.play('grabbing');
    // 上菜(tap)用手势完成时补一次 tap/enter 音（Enter 键已由 InputManager 触发）
    if (step.action === 'tap' && source === 'gesture') audio.play('tapEnter');
    this._playActionFx(step);
    const animDone = this._playStepAnim(step) || Promise.resolve();
    this._flashFocus(true);
    const act = ACTIONS[step.action];
    const tag = source === 'gesture' ? '🤚' : '⏎';
    this._toast(`${tag} ${act.icon} ${step.text} ✓`, true);

    // 共享碗盛装/取空（fillFood：把成品食材图叠到盘/碗中）
    //   动画类步骤：成品要等动画播完、砧板/碗上的过程图消失后，才落入 dish。
    //     - chop / chopSeq(切菜)：等切菜动画 Promise resolve(此时砧板上的菜已淡出)
    //     - stir(搅拌)：等搅拌时长 + 缓冲
    //     - pourSeq(多瓶依次倒)：等所有瓶子倒完 + 成品展示
    //   其余步骤即时盛装。
    if (step.fills) {
      const anim = step.anim;
      const fillId = step.fills, foodSrc = step.fillFood;
      if (anim && foodSrc && (anim.fx === 'chop' || anim.fx === 'chopSeq')) {
        // 切菜：砧板上的食材切完消失后，成品才出现在 dish
        animDone.then(() => this._setBowl(fillId, true, foodSrc));
      } else if (anim && foodSrc && (anim.fx === 'stir' || anim.fx === 'pourSeq')) {
        let fillDelay = 0;
        if (anim.fx === 'stir') {
          fillDelay = (anim.duration || 2400) + 700;
        } else {
          // 每瓶约 2.0s + 瓶间隔 0.28s + 末尾成品展示 0.5s
          const n = (anim.bottles || []).length || 1;
          fillDelay = n * 2020 + (n - 1) * 280 + 520;
        }
        this._setBowl(fillId, true);                 // 先只切到"已盛装"态(去灰)，不放成品图
        setTimeout(() => this._setBowl(fillId, true, foodSrc), fillDelay);
      } else {
        this._setBowl(step.fills, true, step.fillFood);
      }
    }
    if (step.empties) this._setBowl(step.empties, false);
    // 通用「工位叠加/移除食材图层」（用于擂钵/炒锅等非共享碗工位）：
    //   showFood: 在某工位叠一张食材透明图（可带 morphTo 做 CSS 渐变过渡，如 green→toast）
    //   hideFood: 移除某工位的叠加食材图层
    if (step.hideFood) {
      const ids = Array.isArray(step.hideFood) ? step.hideFood : [step.hideFood];
      ids.forEach((id) => this._hideStationFood(id));
    }
    if (step.showFood) {
      const list = Array.isArray(step.showFood) ? step.showFood : [step.showFood];
      list.forEach((sf) => this._showStationFood(sf.into, sf.img, sf));
    }
    // 抓取飞行（grabFly）：食材从源工位飞到目标工位。
    //   land:true → 落点后留下持久食材图。落点形态有两种：
    //     · fillBowl:true → 落进共享碗(dish)，用 _setBowl 盛装(去灰+成品图)
    //     · 否则 → 在目标工位叠一张 station-food(擂钵/炒锅等)
    //   landImg：落地后显示的图(默认=飞行图 img)，用于"飞 A 落地变 B"(如飞虎皮青椒、落地显示擂钵内版本)。
    //   morphTo/morphDelay：落地后再渐变成另一张图(同位等大，如 green→toast)。
    //   z：落地 station-food 的 z-index(图层叠放顺序)。
    //   为保证"飞行→落地"大小一致，land 用目标工位盒子(w/h)+pad 做 fit。
    if (step.grabFly) {
      const flies = Array.isArray(step.grabFly) ? step.grabFly : [step.grabFly];
      flies.forEach((g) => {
        const landPad = g.pad != null ? g.pad : 0.3;
        const landImg = g.landImg || g.img;
        let flyOpts = { size: g.size, duration: g.duration };
        if (g.land) {
          const toSt = getStation(g.to);
          if (toSt) flyOpts = { duration: g.duration, fitW: toSt.w, fitH: toSt.h, fitPad: landPad };
        }
        this._flyFood(g.from, g.to, g.img, flyOpts).then(() => {
          if (!g.land) return;
          if (g.fillBowl) {
            // 落进共享碗：盛装态 + 成品图
            this._setBowl(g.to, true, landImg);
          } else {
            // 叠在工位上的持久食材层(支持 slot/z/dx/dy/morphTo)
            this._showStationFood(g.to, landImg, {
              pad: landPad, slot: g.slot || 'grab', dx: g.dx, dy: g.dy, z: g.z,
              morphTo: g.morphTo, morphDelay: g.morphDelay,
            });
          }
        });
      });
    }
    // 屏幕悬浮元素：spawn 生成一个悬浮于屏幕的元素(随视图切换始终可见，如金钱蛋生鸡蛋)
    if (step.floatSpawn) {
      this._showFloatItem(step.floatSpawn.img, step.floatSpawn);
    }
    // 水煮序列(boilSeq)：悬浮蛋飞入锅→锅内 boiling_eggs 停留→消失→dish 出现成品。
    //   开始本步(手势正确判定完成)即让屏幕悬浮蛋飞入锅并消失，不再补回保留。
    if (step.boilSeq) {
      const bs = step.boilSeq;
      // 音效：进入煮鸡蛋步骤 → boiling 循环，直到鸡蛋出现在 dish 才停。
      audio.startLoop('boiling');
      // 1) 屏幕悬浮蛋飞入锅中后消失（这一步开始悬浮蛋即消失）
      this._floatItemToWok().then(() => {
        // 2) 锅内出现 boiling_eggs：稍微下移(dy:-18)使蛋落在水面里；z:1 让蛋在锅之上、
        //    但在 CSS 水效(wok-water z:2)之下，呈现"鸡蛋泡在水中"。
        this._showStationFood('wok', bs.boiling, { pad: bs.boilPad != null ? bs.boilPad : 0.42, slot: 'boil', dy: -18, z: 1 });
        setTimeout(() => {
          this._hideStationFood('wok', 'boil');
          // 3) boiling 消失后，dish(共享碗)才出现成品(peeable_eggs)
          if (bs.fills) this._setBowl(bs.fills, true, bs.fillFood);
          audio.stopLoop('boiling');   // 煮蛋完成、蛋已入 dish → 停煮蛋声
          // 4) 本步完成后锅中水效淡出消失
          this._clearWokWater();
        }, bs.boilMs != null ? bs.boilMs : 2600);
      });
    }
    // 清除屏幕悬浮元素（如金钱蛋取出熟蛋时，原悬浮生鸡蛋消失）
    if (step.floatClear) this._clearFloatItem();
    // 炒锅水效淡出（水煮完成/不再需要水时）
    if (step.clearWokWater) {
      const wokEl = this._stationEls['wok'];
      const water = wokEl && wokEl.querySelector('.wok-water');
      if (water) { water.classList.add('is-fadeout'); setTimeout(() => water.remove(), 650); }
    }
    if (step.station === 'seasoning' || step.station === 'aromatics') this._playSmartSeasoning(step);

    this.stepIndex++;
    this._refreshTaskList();
    this._resetHold(); this._hideIdle();
    this._needRearm = true;       // 完成后要求重新做手势，避免连续同款手势误判下一步
    this._wrongWarned = false;    // 新步骤重置错误工位提示
    gesture.reset();

    // 是否进入炒制阶段：完成了 cookStart 前一步（即下一步是 cookStart "上菜"）
    if (this.cookStart >= 0 && this.stepIndex === this.cookStart) {
      this._enterCookPhase();
      this._updateFocus();
      return;
    }

    if (this.stepIndex >= this.steps.length) { this._finish(); return; }
    const next = this._curStep();
    this._updateFocus();
    this._updateGestureNeed();
    this._updateHint();
    this._enterAt = performance.now();
    if (next && next.area !== this.area) {
      this._toast(`下一步在「${AREA_LABEL[next.area]}」，按 ${next.area === 'prep' ? '1' : '2'} 切换`, true);
    }
  }

  /** 共享碗/盘的"盛装/取空"视觉。
   *  filled=true 时，若给了 foodImg，则在盘内叠一张「切好的菜」透明图（按盘等比缩放居中，
   *  带落盘动画），模拟把切好的食材放进备好的菜盘里；取空(filled=false)则移除该叠层。 */
  _setBowl(id, filled, foodImg) {
    const el = this._stationEls[id];
    if (!el) return;
    el.classList.toggle('is-filled', filled);
    el.classList.toggle('is-empty', !filled);
    el.classList.add('bowl-pulse');
    setTimeout(() => el && el.classList.remove('bowl-pulse'), 500);

    if (filled && foodImg) {
      let food = el.querySelector('.dish-food');
      if (!food) {
        food = document.createElement('div');
        food.className = 'dish-food';
        el.appendChild(food);
      }
      const st = getStation(id);
      const boxW = (st ? st.w : el.clientWidth) || 120;
      const boxH = (st ? st.h : el.clientHeight) || 80;
      // 盘内留边居中（食材约占盘 78%）
      fitImageToBox(food, foodImg, boxW, boxH, { pad: 0.12 }).then((ok) => {
        if (ok) { food.classList.remove('is-drop'); void food.offsetWidth; food.classList.add('is-drop'); }
        else food.remove();
      });
    } else if (!filled) {
      const food = el.querySelector('.dish-food');
      if (food) food.remove();
    }
  }

  /** 在任意工位上叠加一张食材透明图（擂钵/炒锅等非共享碗工位）。
   *  opts.slot: 槽位标识(默认 'a')；不同 slot 的食材层可在同一工位共存(如擂钵内青椒+皮蛋)。
   *  opts.morphTo: 叠加后经 opts.morphDelay(默认 800ms) 渐变成另一张图(同位交叉淡入)，
   *                用于"green_peppers 干烧逐渐变成 toast_green_peppers"。
   *  opts.pad: 食材相对工位框的内边距(默认 0.16，碗/锅内留点边)。
   *  opts.dx/dy: 槽位偏移百分比，便于多食材在碗内错开摆放。 */
  _showStationFood(id, foodImg, opts = {}) {
    const el = this._stationEls[id];
    if (!el || !foodImg) return;
    const st = getStation(id);
    const boxW = (st ? st.w : el.clientWidth) || 120;
    const boxH = (st ? st.h : el.clientHeight) || 120;
    const pad = opts.pad != null ? opts.pad : 0.16;
    const slot = opts.slot || 'a';
    let food = el.querySelector(`.station-food[data-slot="${slot}"]`);
    if (!food) {
      food = document.createElement('div');
      food.className = 'station-food';
      food.dataset.slot = slot;
      el.appendChild(food);
    }
    if (opts.dx || opts.dy) food.style.transform = `translate(${opts.dx || 0}%, ${opts.dy || 0}%)`;
    if (opts.z != null) food.style.zIndex = opts.z;
    fitImageToBox(food, foodImg, boxW, boxH, { pad }).then((ok) => {
      if (!ok) { food.remove(); return; }
      food.classList.remove('is-drop'); void food.offsetWidth; food.classList.add('is-drop');
      // 渐变过渡：叠一层目标图在上方，交叉淡入后替换主层并移除过渡层
      if (opts.morphTo) {
        const delay = opts.morphDelay != null ? opts.morphDelay : 800;
        setTimeout(() => {
          if (!food.isConnected) return;
          const morph = document.createElement('div');
          morph.className = 'station-food station-food--morph';
          // 继承主层的槽位偏移(dx/dy)，避免渐变过渡时图位跳动
          if (opts.dx || opts.dy) morph.style.transform = `translate(${opts.dx || 0}%, ${opts.dy || 0}%)`;
          if (opts.z != null) morph.style.zIndex = opts.z;
          el.appendChild(morph);
          fitImageToBox(morph, opts.morphTo, boxW, boxH, { pad }).then((ok2) => {
            if (!ok2) { morph.remove(); return; }
            requestAnimationFrame(() => morph.classList.add('is-shown'));
            setTimeout(() => {
              // 用目标图更新主层背景，再移除过渡层，保持最终态
              food.style.backgroundImage = morph.style.backgroundImage;
              food.style.backgroundSize = morph.style.backgroundSize;
              food.style.backgroundPosition = morph.style.backgroundPosition;
              morph.remove();
            }, 1100);
          });
        }, delay);
      }
    });
  }

  /** 移除某工位上叠加的食材图层（默认全清；给 slot 则只清该槽） */
  _hideStationFood(id, slot) {
    const el = this._stationEls[id];
    if (!el) return;
    const sel = slot ? `.station-food[data-slot="${slot}"]` : '.station-food';
    el.querySelectorAll(sel).forEach((f) => f.remove());
  }

  /** 抓取飞行：一张食材透明图从源工位中心抛物线飞到目标工位中心。
   *  两端都用世界坐标(stations.js 的 x/y)，飞行元素挂在世界长卷里，
   *  自动跟随当前视图平移。返回 Promise，落点后 resolve。
   *  opts.size 飞行图边长(px, 默认 86)；opts.duration 时长(ms, 默认 680)。
   *  opts.fitW/fitH/fitPad: 指定时飞行元素用该盒子+pad 做 fitImageToBox，
   *    使落点物体大小与"落地后留在工位的食材"严格一致(变成一个不跳变)。 */
  _flyFood(fromId, toId, imgSrc, opts = {}) {
    const from = getStation(fromId), to = getStation(toId);
    if (!from || !to || !imgSrc) return Promise.resolve();
    const useBox = opts.fitW && opts.fitH;
    const boxW = useBox ? opts.fitW : (opts.size || 86);
    const boxH = useBox ? opts.fitH : (opts.size || 86);
    const pad = opts.fitPad != null ? opts.fitPad : 0;
    const fly = document.createElement('div');
    fly.className = 'fly-food';
    fly.style.width = boxW + 'px';
    fly.style.height = boxH + 'px';
    fly.style.left = from.x + 'px';
    fly.style.top = from.y + 'px';
    this._worldEl.appendChild(fly);
    return fitImageToBox(fly, imgSrc, boxW, boxH, { pad }).then((ok) => {
      if (!ok) { fly.remove(); return; }
      fly.style.setProperty('--fdx', (to.x - from.x) + 'px');
      fly.style.setProperty('--fdy', (to.y - from.y) + 'px');
      fly.style.animationDuration = (opts.duration || 680) + 'ms';
      requestAnimationFrame(() => fly.classList.add('is-fly'));
      return new Promise((res) => {
        setTimeout(() => { fly.remove(); res(); }, (opts.duration || 680) + 40);
      });
    });
  }

  _playActionFx(step) {
    const el = this._stationEls[step.station];
    if (!el) return;
    const hand = el.querySelector('[data-hand]');
    const fx = el.querySelector('[data-fx]');
    if (hand) {
      const emojiMap = { grabbing: '🤏', chopping: '🔪', stirring: '🥄', pouring: '🫗', tossing: '🔥', tap: '👆' };
      hand.textContent = emojiMap[step.action] || '🖐️';
      hand.classList.remove('act-grab', 'act-chop', 'act-stir', 'act-pour', 'act-toss', 'act-tap');
      void hand.offsetWidth;
      hand.classList.add('act-' + step.action.slice(0, 4), 'is-show');
      setTimeout(() => hand && hand.classList.remove('is-show'), 700);
    }
    if (fx) {
      const fxMap = { grabbing: '✨', chopping: '💥', stirring: '🌀', pouring: '💧', tossing: '🔥', tap: '🎉' };
      fx.textContent = fxMap[step.action] || '✨';
      fx.classList.remove('is-burst'); void fx.offsetWidth; fx.classList.add('is-burst');
    }
  }

  /** 根据步骤的 anim 元数据播放对应烹饪动画（纯视觉，不影响判定）。
   *  返回 Promise：切菜类(chop/chopSeq)在动画完整播完(砧板上的菜淡出)后 resolve，
   *  供 _completeStep 精确控制"砧板上消失后成品才落入 dish"。其它类型返回 resolved。 */
  _playStepAnim(step) {
    const anim = step.anim;
    if (!anim) return Promise.resolve();
    if (anim.fx === 'chop') {
      // 切菜：在砧板上播放刀切序列。切菜期间隐藏案板上静置的菜刀(knife-deco)，
      //   因为此时刀已"拿在手里"(knife_in_hand)，切完再恢复。
      //   抓取落在砧板上的食材(grab 槽)此刻交给切菜动画接管，先移除避免与 raw 层重叠。
      const boardEl = this._stationEls['board'];
      const knifeDeco = this._stationEls['knife-deco'];
      this._hideStationFood('board', 'grab');
      if (knifeDeco) knifeDeco.style.visibility = 'hidden';
      // fitGrab:true → 原料层用与"抓取落在砧板上的食材"完全相同的 fitImageToBox
      //   盒子(砧板 w/h)与 pad，保证切菜起始帧与落地食材严格等大("变成一个"不跳变)。
      const boardSt = getStation('board');
      const fitBox = anim.fitGrab && boardSt
        ? { w: boardSt.w, h: boardSt.h, pad: anim.fitPad != null ? anim.fitPad : 0.34 }
        : null;
      return playChop(boardEl, {
        rawImg: anim.raw, cuttingImg: anim.cutting, doneImg: anim.done,
        cuts: anim.cuts || 4, knifeImg: anim.knife, opaque: anim.opaque, fitBox, rotate: anim.rotate,
      }).then(() => {
        if (knifeDeco) knifeDeco.style.visibility = '';
      });
    } else if (anim.fx === 'chopSeq') {
      // 连续切两段（如金钱蛋切辣椒：先青椒、后红椒），最后在砧板展示成品(done)。
      //   每段都是一次完整的刀切；段与段之间无缝衔接，切菜期间始终隐藏静置菜刀。
      const boardEl = this._stationEls['board'];
      const knifeDeco = this._stationEls['knife-deco'];
      // 移除抓取落在砧板上的青/红椒(grab 槽)，交给切菜动画接管
      if (anim.clearGrab) {
        const slots = Array.isArray(anim.clearGrab) ? anim.clearGrab : [anim.clearGrab];
        slots.forEach((s) => this._hideStationFood('board', s));
      }
      if (knifeDeco) knifeDeco.style.visibility = 'hidden';
      const boardSt = getStation('board');
      const fitBox = anim.fitGrab && boardSt
        ? { w: boardSt.w, h: boardSt.h, pad: anim.fitPad != null ? anim.fitPad : 0.34 }
        : null;
      const segs = anim.segments || [];
      const playSeg = (i) => {
        if (i >= segs.length) { if (knifeDeco) knifeDeco.style.visibility = ''; return Promise.resolve(); }
        const sg = segs[i];
        const isLast = i === segs.length - 1;
        return playChop(boardEl, {
          rawImg: sg.raw, cuttingImg: sg.cutting,
          // 仅最后一段展示总成品(done)；前面各段展示自己的"被切"态即可
          doneImg: isLast ? (anim.done || sg.cutting) : sg.cutting,
          cuts: anim.cuts || 4, knifeImg: anim.knife, opaque: sg.opaque, fitBox, rotate: anim.rotate,
        }).then(() => playSeg(i + 1));
      };
      return playSeg(0);
    } else if (anim.fx === 'stir') {
      // 搅拌：在指定容器(默认当前工位)上播放
      const el = this._stationEls[step.station];
      return playStir(el, { stirImg: anim.stir, doneImg: anim.done, duration: anim.duration || 2400 });
    } else if (anim.fx === 'pour') {
      // 倒调料：液体/固体。一定倒进【对应容器】——
      //   优先用 anim.into 指定的容器；否则默认倒进当前步骤所选工位(step.station)。
      //   这样"料汁碗里倒调料"落入料汁碗、"倒油进炒锅"落入炒锅，不再统一倒进锅。
      const targetId = anim.into || step.station || 'wok';
      const targetEl = this._stationEls[targetId];
      // 落点对准容器中心：圆锅/盘等大容器中心略偏上(锅膛)，碗类居中
      const st = getStation(targetId);
      const landY = anim.landY != null ? anim.landY
        : (st && st.shape === 'wok') ? 34
        : 52;
      playPour(targetEl, {
        state: anim.state,
        bottle: anim.bottle,
        bottleImg: anim.bottleImg,
        bowlImg: anim.bowlImg,    // 给定则用"端碗倒料"模式(碗与料汁一起倾斜)
        color: anim.color,
        landY,
      });
    } else if (anim.fx === 'pourSeq') {
      // 多瓶依次倒入同一容器（如料汁碗：油→盐→糖→酱），最后碗内留下成品(done)。
      const targetId = anim.into || step.station;
      const targetEl = this._stationEls[targetId];
      const st = getStation(targetId);
      const landY = anim.landY != null ? anim.landY
        : (st && st.shape === 'wok') ? 34
        : 52;
      playPourSeq(targetEl, { bottles: anim.bottles || [], doneImg: anim.done, landY });
    } else if (anim.fx === 'cook') {
      // 炒制下锅：在炒锅内叠加一个图层并翻炒。anim.z 指定 z-index；anim.scale 放大；
      //   anim.bgX 水平偏移该层(background-position-x %，如金钱蛋熟蛋向右移到锅中)。
      const wokEl = this._stationEls['wok'];
      cookLayers.addLayer(wokEl, anim.layer, anim.img, anim.z, anim.scale, anim.bgX);
    } else if (anim.fx === 'pound') {
      // 擂：擂棒在擂钵口反复捣压(playPound)。捣压结束后：
      //   1) 清掉擂钵内的原料层(青椒/皮蛋)，显示擂好的成品(resultImg)在擂钵中并停留 holdMs；
      //   2) 之后成品从擂钵消失，转移到出菜盘(plate)中。
      const mortarEl = this._stationEls[step.station] || this._stationEls['mortar'];
      const plateEl = this._stationEls['plate'];
      return playPound(mortarEl, { stickImg: anim.stick, duration: anim.duration || 2600 }).then(() => {
        // 擂钵原料层清空 → 显示擂好的成品(完全在擂钵内, pad 大一点防溢出)
        this._hideStationFood(step.station);
        this._showStationFood(step.station, anim.result, { pad: anim.resultPad != null ? anim.resultPad : 0.26, slot: 'result' });
        const hold = anim.holdMs != null ? anim.holdMs : 1400;
        setTimeout(() => {
          // 成品从擂钵消失 → 出现在出菜盘
          this._hideStationFood(step.station, 'result');
          if (plateEl) this._showStationFood('plate', anim.result, { pad: 0.16, slot: 'plated' });
        }, hold);
      });
    }
    return Promise.resolve();
  }

  _burstAt(id, emoji) {
    const el = this._stationEls[id];
    if (!el) return;
    const fx = el.querySelector('[data-fx]');
    if (fx) { fx.textContent = emoji; fx.classList.remove('is-burst'); void fx.offsetWidth; fx.classList.add('is-burst'); }
  }

  _playSmartSeasoning(step) {
    const el = this._stationEls[step.station];
    if (!el) return;
    el.querySelectorAll('.bottle').forEach((b, i) => {
      b.classList.remove('is-fly'); void b.offsetWidth;
      setTimeout(() => b.classList.add('is-fly'), i * 120);
      setTimeout(() => b && b.classList.remove('is-fly'), 900 + i * 120);
    });
  }

  _flashFocus(ok) {
    const el = this._stationEls[this.focusId];
    if (!el) return;
    el.classList.add(ok ? 'is-hit' : 'is-miss');
    setTimeout(() => el && el.classList.remove('is-hit', 'is-miss'), 300);
  }

  _refreshTaskList() {
    this._taskEls.forEach((li, i) => {
      const isDone = i < this.stepIndex;
      const isCur = i === this.stepIndex && !this._cooking;
      li.classList.toggle('is-done', isDone);
      li.classList.toggle('is-current', isCur);
      li.querySelector('.task-item__check').textContent = isDone ? '✓' : (isCur ? '▶' : '○');
    });
    const curEl = this._taskEls[this.stepIndex];
    if (curEl) curEl.scrollIntoView({ block: 'nearest' });
  }

  _toast(msg, good, ms = TOAST_MS) {
    this._toastEl.textContent = msg;
    this._toastEl.className = 'cook-toast is-show' + (good ? ' is-good' : ' is-warn');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { this._toastEl.className = 'cook-toast'; }, ms);
  }

  /** 立即清除提示弹窗（玩家已完成被提示的操作，如顺利切到目标区） */
  _clearToast() {
    clearTimeout(this._toastTimer);
    if (this._toastEl) this._toastEl.className = 'cook-toast';
  }

  _updateHint() {
    const items = [
      { key: '1 / 2', label: '备菜区 / 烹饪区' },
      { key: 'W A S D', label: '选择工位' },
    ];
    if (gesture.available) items.push({ key: '手势', label: '完成动作' }, { key: 'Enter', label: '后备确认' });
    else items.push({ key: 'Enter', label: '执行动作' });
    items.push({ key: 'Esc', label: '返回' });
    setHint(items);
  }

  // ---------------- 返回确认 ----------------
  _openConfirm() {
    this._confirmOpen = true;
    this._confirmChoice = 0;
    this._confirmMask.hidden = false;
    requestAnimationFrame(() => this._confirmMask.classList.add('is-show'));
    this._renderConfirmFocus();
  }
  _closeConfirm() {
    this._confirmOpen = false;
    this._confirmMask.classList.remove('is-show');
    setTimeout(() => { if (this._confirmMask) this._confirmMask.hidden = true; }, 200);
  }
  _renderConfirmFocus() {
    this._confirmYes.classList.toggle('is-focused', this._confirmChoice === 0);
    this._confirmNo.classList.toggle('is-focused', this._confirmChoice === 1);
  }
  _onConfirmInput(action) {
    switch (action) {
      case 'left': case 'right': case 'up': case 'down':
        this._confirmChoice = this._confirmChoice === 0 ? 1 : 0; this._renderConfirmFocus(); break;
      case 'confirm':
        if (this._confirmChoice === 0) { this._closeConfirm(); this._leave(); }
        else this._closeConfirm();
        break;
      case 'back': this._closeConfirm(); break;
    }
  }

  _leave() { this.manager.go('level-select'); }

  // ---------------- 完成结算（放大庆祝 + 三选项） ----------------
  _finish() {
    this.done = true;
    this._cooking = false;
    this._cookPhaseEl.hidden = true;
    this._setHold(0); this._hideIdle();
    // 音效：停掉一切动作循环音 + 背景音乐，播放"上菜成功"庆祝音（避免与 BGM 重叠）
    audio.stopAllLoops();
    audio.stopBgm();
    audio.play('success');
    markCleared(this.dishId);
    // 上菜成功成品图：与选关界面同一张图、同一适配算法(applyDishImage)，保证大小位置一致
    applyDishImage(this._finishImg, this.dishImage, this.dishName, 158);
    this._finishDish.textContent = `《${this.dishName}》`;

    // 计算"下一关"：可玩关卡里当前的下一个；已是最后一关则禁用
    const dishes = getPlayableDishes();
    this._curDishIndex = Math.max(0, dishes.findIndex((d) => d.id === this.dishId));
    this._hasNext = this._curDishIndex < dishes.length - 1;
    this._nextDish = this._hasNext ? dishes[this._curDishIndex + 1] : null;
    const nextBtn = this._finishBtns.find((b) => b.dataset.finishbtn === 'next');
    if (nextBtn) {
      nextBtn.classList.toggle('is-disabled', !this._hasNext);
      nextBtn.textContent = this._hasNext ? `➡️ 下一关·${this._nextDish.name}` : '➡️ 已是最后一关';
    }

    // 默认聚焦"再炒一次"（索引 1），可玩性更高
    this._finishChoice = 1;
    this._renderFinishFocus();

    this._finishEl.hidden = false;
    requestAnimationFrame(() => this._finishEl.classList.add('is-show'));
    setHint([{ key: 'A / D', label: '选择' }, { key: 'Enter / 👆点击', label: '确认' }]);
    gesture.reset();

    // 上菜成功后 tap 手势 = 确认当前选项（带 rearm 守卫，避免连点）
    this._finishTapArmed = false;
    setTimeout(() => { this._finishTapArmed = true; }, 800);  // 给手离开上菜手势的时间
    this._finishTapOff = gesture.subscribeTap(() => {
      if (this.done && this._finishTapArmed) this._doFinishChoice();
    });
  }

  _renderFinishFocus() {
    this._finishBtns.forEach((b, i) => b.classList.toggle('is-focused', i === this._finishChoice));
  }

  _onFinishInput(action) {
    switch (action) {
      case 'left':
        do { this._finishChoice = (this._finishChoice - 1 + this._finishBtns.length) % this._finishBtns.length; }
        while (this._finishBtns[this._finishChoice].classList.contains('is-disabled'));
        this._renderFinishFocus(); break;
      case 'right':
        do { this._finishChoice = (this._finishChoice + 1) % this._finishBtns.length; }
        while (this._finishBtns[this._finishChoice].classList.contains('is-disabled'));
        this._renderFinishFocus(); break;
      case 'confirm':
        this._doFinishChoice(); break;
    }
  }

  _doFinishChoice() {
    const btn = this._finishBtns[this._finishChoice];
    if (!btn || btn.classList.contains('is-disabled')) return;
    if (this._finishTapOff) this._finishTapOff();
    const choice = btn.dataset.finishbtn;
    if (choice === 'home') {
      this.manager.go('menu');
    } else if (choice === 'retry') {
      this.manager.go('cooking', { dish: { id: this.dishId, name: this.dishName } });
    } else if (choice === 'next' && this._hasNext) {
      this.manager.go('cooking', { dish: this._nextDish });
    }
  }
}
