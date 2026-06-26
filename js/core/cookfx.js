/**
 * cookfx.js —— 烹饪动画引擎（纯视觉层，独立于手势判定）
 *
 * 设计原则（干净替换 / 不动底层）：
 *   - 本模块只做 DOM 叠加 + CSS 动画编排，不读写任何游戏判定状态。
 *   - CookingScene 在「某步完成」时，按 levels.js 步骤上的 anim 元数据调用对应函数。
 *   - 所有临时元素动画结束后自动清理，不残留。
 *
 * 提供能力：
 *   playChop   切菜：刀切 N 下，从右到左，原料右侧逐段替换为「被切」素材。
 *   playStir   搅拌：碗内素材旋转 + 动态模糊，2-3s 后替换为「完成」素材。
 *   playPour   倒调料：液体(线+扩散圆) / 固体(抖动+颗粒)。
 *   cookLayers 炒制三图层管理：addLayer / stir / toss / deepen / clear。
 */

import { fitImageToBox } from './imagefit.js';
import { audio } from './audio.js';

const url = (s) => (s ? `url("${s}")` : 'none');

/** 在某 station 元素内创建一个覆盖层容器（动画舞台） */
function makeStage(stationEl, cls) {
  const stage = document.createElement('div');
  stage.className = 'fx-stage ' + cls;
  stationEl.appendChild(stage);
  return stage;
}

/* ============================================================
   1) 切菜动画（v2：横切 + 碎屑飞出堆叠）
   - 原料(raw)横放在案板上(rotate:true 时再翻转 90°，让长条食材横躺，符合"横着切")。
   - 刀从右往左剁 cuts 下；每剁一下：① 落刀火花；② 从被切处飞出【一个碎屑】
     往右抛落到案板里(flingDebris)，切几次飞几个，后切的碎屑 z 更高、叠在先切的上面。
   - 全部切完 → 原料淡出、碎屑堆短暂保留后，整块替换为「切好」成品并淡出。
   说明：废弃旧的"被切素材在底层随刀揭示"的机制（不再有底部露出）。
   ============================================================ */
export function playChop(stationEl, opts = {}) {
  if (!stationEl) return Promise.resolve();
  const { rawImg, cuttingImg, doneImg, cuts = 4, knifeImg = '', rotate = false } = opts;
  // 是否需要"去白"(白底素材用 multiply 混合)：默认按 .jpg 扩展名推断，
  //   但可用 opts.opaque 显式覆盖——因为有些 .jpg 实为透明通道(如 peeable_egg.jpg)，不应去白。
  const isOpaque = (s) => (opts.opaque != null ? !!opts.opaque : /\.jpe?g(\?|$)/i.test(s || ''));
  // fitBox：{w,h,pad} 给定时，raw 用 fitImageToBox 按物体轮廓精准缩放，
  //   与抓取落在砧板上的食材(同样 fitImageToBox + 同盒同 pad)严格等大，实现"无缝变成一个"。
  const fitBox = opts.fitBox || null;
  // 碎屑用的素材：优先「被切时」碎屑图，回退「切好」成品图
  const debrisImg = cuttingImg || doneImg;
  return new Promise((resolve) => {
    const stage = makeStage(stationEl, 'fx-chop' + (fitBox ? ' fx-chop--fit' : ''));
    // 切菜音：循环播放，直到切菜动画整体结束（在 resolve 前 stopLoop）
    audio.startLoop('chopping');

    // 原料：外层 raw 负责【屏幕坐标系】的右侧裁切(clip-path)，
    //   内层 inner 负责承载背景图与可选的 90° 旋转(横切方向)。
    //   两者解耦后，无论是否旋转，"右边消失"始终对应屏幕方向，与刀的左右移动一致。
    const raw = document.createElement('div');
    raw.className = 'fx-chop__raw';
    const inner = document.createElement('div');
    inner.className = 'fx-chop__food fx-chop__raw-inner'
      + (isOpaque(rawImg) ? ' fx-chop__food--dewhite' : '')
      + (rotate ? ' fx-chop__raw-inner--rot' : '');
    raw.appendChild(inner);

    // 刀：优先用「手持菜刀」素材图，无图回退 emoji
    const knife = document.createElement('div');
    knife.className = 'fx-chop__knife' + (knifeImg ? ' fx-chop__knife--img' : '');
    if (knifeImg) knife.style.backgroundImage = url(knifeImg);
    else knife.textContent = '🔪';

    stage.append(raw, knife);

    const sizeReady = fitBox
      ? fitImageToBox(inner, rawImg, fitBox.w, fitBox.h, { pad: fitBox.pad || 0 })
      : Promise.resolve().then(() => { inner.style.backgroundImage = url(rawImg); });

    let i = 0;
    const chopOnce = () => {
      // 刀落点：从右往左推进，每刀移动一段固定距离，落在原料当前的右边缘
      const posR = 72 - (i * (48 / cuts));
      knife.style.left = posR + '%';
      knife.classList.remove('is-chop'); void knife.offsetWidth; knife.classList.add('is-chop');
      // 半拍后切下：落刀火花 + 飞出一个碎屑；并把【刀位置右边的原料】裁掉消失。
      //   原料按 cuts 等分，第 i 刀裁掉右侧 (i+1)/cuts 段 —— 刀切到哪，右边就少一截。
      setTimeout(() => {
        spark(stage, posR);
        flingDebris(stage, debrisImg, posR, i, isOpaque(debrisImg));
        const shrink = ((i + 1) / cuts) * 100;   // 右侧累计裁掉的百分比
        raw.style.setProperty('--chop-shrink', shrink + '%');
      }, 180);
      i++;
      if (i < cuts) {
        setTimeout(chopOnce, 360);
      } else {
        // 全部切完 → 原料已被整段裁光，碎屑堆短暂保留后整体替换为「切好」成品
        setTimeout(() => {
          audio.stopLoop('chopping');   // 切的动作结束 → 停切菜声（成品展示阶段静音）
          knife.style.opacity = '0';
          raw.classList.add('is-chopped-out');   // 原料淡出(此时已裁光，仅做收尾)
          const finalImg = doneImg || cuttingImg;
          const done = document.createElement('div');
          done.className = 'fx-chop__food fx-chop__done' + (isOpaque(finalImg) ? ' fx-chop__food--dewhite' : '');
          stage.appendChild(done);
          const showDone = () => {
            done.classList.add('fx-chop__cut--done');
            // 碎屑堆淡出，成品凸显
            stage.querySelectorAll('.fx-chop__debris').forEach((d) => {
              d.style.transition = 'opacity 0.4s ease'; d.style.opacity = '0';
            });
            setTimeout(() => {
              stage.classList.add('is-fadeout');
              setTimeout(() => { stage.remove(); audio.stopLoop('chopping'); resolve(); }, 420);
            }, 650);   // 成品停留时间，让"切好的样子"看得清
          };
          if (fitBox) {
            fitImageToBox(done, finalImg, fitBox.w, fitBox.h, { pad: fitBox.pad || 0 }).then(showDone);
          } else {
            done.style.backgroundImage = url(finalImg);
            showDone();
          }
        }, 300);
      }
    };
    sizeReady.then(() => requestAnimationFrame(() => setTimeout(chopOnce, 120)));
  });
}

/** 切一刀飞出一个碎屑：从被切处(fromPct)抛物线飞到案板右侧落点并堆叠。
 *  idx 越大 z 越高 → 后切的碎屑叠在先切的上面。 */
function flingDebris(stage, imgSrc, fromPct, idx, dewhite) {
  if (!imgSrc) return;
  const d = document.createElement('div');
  d.className = 'fx-chop__debris' + (dewhite ? ' fx-chop__food--dewhite' : '');
  d.style.backgroundImage = url(imgSrc);
  d.style.left = fromPct + '%';
  d.style.zIndex = String(10 + idx);            // 后切的在上面
  // 落点：案板右侧偏中，带轻微随机散开，模拟切下的菜堆在一起
  const landX = 74 + (Math.random() * 12 - 6);  // 68%~80%
  const landY = 56 + (Math.random() * 14 - 7);  // 落在案板内
  d.style.setProperty('--dx', (landX - fromPct) + '%');
  d.style.setProperty('--dy', (landY - 40) + '%');
  stage.appendChild(d);
  requestAnimationFrame(() => d.classList.add('is-fling'));
}

function spark(stage, leftPct) {
  const s = document.createElement('div');
  s.className = 'fx-chop__spark';
  s.style.left = leftPct + '%';
  s.textContent = '✦';
  stage.appendChild(s);
  setTimeout(() => s.remove(), 360);
}

/* ============================================================
   2) 搅拌动画（腌肉）
   碗内放「搅拌中」素材，旋转 + 动态模糊持续 duration，结束替换「完成」素材。
   ============================================================ */
export function playStir(stationEl, opts = {}) {
  if (!stationEl) return Promise.resolve();
  const { stirImg, doneImg, duration = 2400 } = opts;
  return new Promise((resolve) => {
    const stage = makeStage(stationEl, 'fx-stir');
    // 搅拌音(非擂)：循环，直到搅拌动画结束
    audio.startLoop('stirring');
    const food = document.createElement('div');
    food.className = 'fx-stir__food is-spin';
    food.style.backgroundImage = url(stirImg);
    const spoon = document.createElement('div');
    spoon.className = 'fx-stir__spoon';
    spoon.textContent = '🥄';
    stage.append(food, spoon);

    setTimeout(() => {
      food.classList.remove('is-spin');
      food.classList.add('is-settle');
      food.style.backgroundImage = url(doneImg);
      spoon.style.opacity = '0';
      audio.stopLoop('stirring');
      setTimeout(() => {
        stage.classList.add('is-fadeout');
        setTimeout(() => { stage.remove(); resolve(); }, 360);
      }, 420);
    }, duration);
  });
}

/* ============================================================
   2b) 擂动画（擂辣椒皮蛋）
   擂棒(stick)斜插在擂钵口，顺着棒长方向(轴向)反复上下捣压 duration 时长，
   模拟"擂"的动作；结束后擂棒淡出。纯视觉，落点食材的出现/消失由调用方控制。
   ============================================================ */
export function playPound(stationEl, opts = {}) {
  if (!stationEl) return Promise.resolve();
  const { stickImg = '', duration = 2600 } = opts;
  return new Promise((resolve) => {
    const stage = makeStage(stationEl, 'fx-pound');
    // 擂(grinding)音：循环，直到擂动画结束
    audio.startLoop('grinding');
    const stick = document.createElement('div');
    stick.className = 'fx-pound__stick' + (stickImg ? ' fx-pound__stick--img' : '');
    if (stickImg) stick.style.backgroundImage = url(stickImg);
    else stick.textContent = '🥢';
    stage.appendChild(stick);
    // 进入：擂棒落到擂钵口，随后开始轴向反复捣压
    requestAnimationFrame(() => stick.classList.add('is-pounding'));
    setTimeout(() => {
      stick.classList.remove('is-pounding');
      stick.classList.add('is-lift');   // 抬起淡出
      audio.stopLoop('grinding');
      setTimeout(() => {
        stage.classList.add('is-fadeout');
        setTimeout(() => { stage.remove(); resolve(); }, 360);
      }, 260);
    }, duration);
  });
}

/* ============================================================
   3) 倒调料动画
   liquid: 瓶移到容器上空 → 倾斜 → 生成一条垂直液线落入 →
           落点生成一个圆形从小扩大、透明度渐降消失。
   solid : 瓶移到容器上空 → 倾斜 → 抖动两下 → 生成小颗粒掉落。
   关键：所有元素都画在【目标容器(stationEl)】内，并落到该容器的"中心"
        (landY 百分比)，确保"一定倒在对应的容器内"。
   ============================================================ */
export function playPour(stationEl, opts = {}) {
  if (!stationEl) return Promise.resolve();
  const {
    state = 'liquid',
    bottle = '🫙',
    bottleImg = '',
    bowlImg = '',         // 给定时：用"碗+碗内料汁"整体倾倒（碗与料汁一起动），而非凭空一个瓶子
    color = 'rgba(245,200,70,0.9)',
    landY = 50,           // 落点纵向位置(%)：液线终点/圆形/颗粒终点都对准容器中心
  } = opts;
  return new Promise((resolve) => {
    const stage = makeStage(stationEl, 'fx-pour');
    stage.style.setProperty('--pour-y', landY + '%');
    // 倒料音：液体=pouring(L)，固体=pouring(S)；循环，与倾倒动画同长。
    const pourSnd = state === 'solid' ? 'pouringS' : 'pouringL';
    audio.startLoop(pourSnd);

    const bot = document.createElement('div');
    if (bowlImg) {
      // 碗倒料模式：外层是碗(bowl.png)，内层叠一张"碗里的料汁"图，二者作为一个整体一起倾斜，
      //   表现"端起这碗料汁往容器里倒"。绕碗口(顶部)翻转，料汁从碗口倒出。
      bot.className = 'fx-pour__bottle fx-pour__bottle--img fx-pour__bowl';
      bot.style.backgroundImage = url(bowlImg);
      const content = document.createElement('div');
      content.className = 'fx-pour__bowl-content';
      content.style.backgroundImage = url(bottleImg || bowlImg);
      bot.appendChild(content);
    } else {
      bot.className = 'fx-pour__bottle' + (bottleImg ? ' fx-pour__bottle--img' : '');
      if (bottleImg) bot.style.backgroundImage = url(bottleImg);
      else bot.textContent = bottle;
    }
    stage.appendChild(bot);

    // 瓶子飞到容器上空并倾斜
    requestAnimationFrame(() => bot.classList.add('is-up'));

    setTimeout(() => {
      bot.classList.add('is-tilt');
      if (state === 'liquid') {
        // 一条垂直液线，从瓶口落到容器中心
        const line = document.createElement('div');
        line.className = 'fx-pour__line';
        line.style.background = `linear-gradient(${color}, ${color})`;
        stage.appendChild(line);
        requestAnimationFrame(() => line.classList.add('is-fall'));
        // 落点：圆形从小扩大 → 透明度渐降消失
        setTimeout(() => {
          const rip = document.createElement('div');
          rip.className = 'fx-pour__ripple';
          rip.style.borderColor = color;
          stage.appendChild(rip);
          requestAnimationFrame(() => rip.classList.add('is-spread'));
          setTimeout(() => rip.remove(), 900);
        }, 360);
        setTimeout(finish, 1200);
      } else {
        // 固体：抖动两下 + 小颗粒从【瓶口】掉落到容器中心。
        //   瓶子绕瓶口翻转后瓶口落在容器水平中心(~50%)，颗粒由此散落。
        bot.classList.add('is-shake');
        for (let k = 0; k < 9; k++) {
          const g = document.createElement('div');
          g.className = 'fx-pour__grain';
          g.style.left = (44 + Math.random() * 12) + '%';
          g.style.background = color;
          g.style.animationDelay = (k * 60) + 'ms';
          stage.appendChild(g);
          setTimeout(() => g.remove(), 1100 + k * 60);
        }
        setTimeout(finish, 1200);
      }
    }, 460);

    function finish() {
      audio.stopLoop(pourSnd);
      stage.classList.add('is-fadeout');
      setTimeout(() => { stage.remove(); resolve(); }, 360);
    }
  });
}

/* ============================================================
   3b) 多瓶依次倒入（料汁碗）
   按 bottles 顺序，一瓶一瓶地走与 playPour 完全相同的"飞到上空→倾斜→
   液线+扩散圆 / 抖动+颗粒"动画，瓶与瓶之间留间隔；全部倒完后可选地在碗内
   留下成品图(doneImg, 如 sauce_sliced_egg)。所有元素都画在目标容器内。
   bottles: [{ state:'liquid'|'solid', bottleImg, bottle, color }]
   ============================================================ */
export function playPourSeq(stationEl, opts = {}) {
  if (!stationEl) return Promise.resolve();
  const { bottles = [], landY = 52, doneImg = '', gap = 280 } = opts;
  return new Promise((resolve) => {
    let idx = 0;
    const pourNext = () => {
      if (idx >= bottles.length) {
        // 全部倒完：可选地在碗内显示成品(如 sauce_sliced_egg)，短暂弹出后淡出
        if (doneImg) {
          const stage = makeStage(stationEl, 'fx-pour fx-pourseq-done');
          const food = document.createElement('div');
          food.className = 'fx-stir__food is-settle';   // 复用搅拌成品样式(居中 contain)
          food.style.backgroundImage = url(doneImg);
          stage.appendChild(food);
          setTimeout(() => {
            stage.classList.add('is-fadeout');
            setTimeout(() => { stage.remove(); resolve(); }, 360);
          }, 520);
        } else {
          resolve();
        }
        return;
      }
      const b = bottles[idx++];
      playPour(stationEl, {
        state: b.state || 'liquid',
        bottle: b.bottle,
        bottleImg: b.bottleImg,
        color: b.color,
        landY,
      }).then(() => setTimeout(pourNext, gap));
    };
    pourNext();
  });
}

/* ============================================================
   4) 炒制图层管理
   在锅(wok)内维护一个 pan 容器，多图层按 z 序叠放。
   通用类型 z 序：pepper(底) < egg/meat(中) < garlic(顶)。
   - addLayer 下锅：对应层淡入 + 持续翻炒摇摆，并触发一次锅铲翻动。
   - toss     颠锅：锅上下移动，各层不同幅度上抛；可在颠锅时替换某层素材
                    (如金钱蛋：鸡蛋层 chopped_eggs → cooking_eggs)。
   - deepen   炒熟：每次颠锅后用 filter 逐渐加深每层颜色。
   - clear    清理（离开/重开关卡）。
   ============================================================ */
const LAYER_Z = { pepper: 1, egg: 2, meat: 2, garlic: 3 };

function ensurePan(wokEl) {
  let pan = wokEl.querySelector('.fx-pan');
  if (!pan) {
    pan = document.createElement('div');
    pan.className = 'fx-pan';
    pan.dataset.cook = '0';   // 炒熟程度
    // 锅铲
    const sp = document.createElement('div');
    sp.className = 'fx-pan__spatula';
    sp.style.backgroundImage = url(cookLayers._spatulaImg || '');
    if (!cookLayers._spatulaImg) sp.textContent = '🥄';
    pan.appendChild(sp);
    wokEl.appendChild(pan);
  }
  return pan;
}

export const cookLayers = {
  _spatulaImg: '',
  _tossSwap: null,
  _tossMerge: null,
  /** 设定锅铲素材（一次性） */
  setSpatula(src) { this._spatulaImg = src || ''; },

  /** 下锅添加一个图层并翻炒。zOverride 可显式指定该层 z-index(覆盖 LAYER_Z 默认)。
   *  scale 可放大该层食材(独立 CSS scale 属性，不与 transform 动画冲突，如辣椒炒肉放料 +10%)。
   *  bgX 可水平偏移该层图(background-position-x 百分比，默认 50=居中；如金钱蛋熟蛋向右移)。 */
  addLayer(wokEl, type, imgSrc, zOverride, scale, bgX) {
    if (!wokEl) return;
    const pan = ensurePan(wokEl);
    let layer = pan.querySelector('.fx-layer--' + type);
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'fx-layer fx-layer--' + type;
      layer.style.zIndex = zOverride != null ? zOverride : (LAYER_Z[type] || 1);
      layer.style.backgroundImage = url(imgSrc);
      // 插入到锅铲之前，保证锅铲在最上
      pan.insertBefore(layer, pan.querySelector('.fx-pan__spatula'));
    } else if (zOverride != null) {
      layer.style.zIndex = zOverride;
    }
    // 食材放大(独立 scale 属性，与 transform 动画并存不互相覆盖)
    if (scale != null) layer.style.scale = String(scale);
    // 水平偏移(只改 background-position-x，不动 transform，避免覆盖翻炒/颠锅动画)
    if (bgX != null) layer.style.backgroundPositionX = bgX + '%';
    // 显示该层（持久 opacity，不会被后续摇摆动画覆盖）
    layer.classList.add('is-in');
    // 先播一次性"落入弹跳"，结束后切到循环翻炒（避免两个 animation 互相覆盖）
    layer.classList.remove('is-drop', 'is-frying'); void layer.offsetWidth;
    layer.classList.add('is-drop');
    const onDrop = () => {
      layer.removeEventListener('animationend', onDrop);
      layer.classList.remove('is-drop');
      layer.classList.add('is-frying');
    };
    layer.addEventListener('animationend', onDrop);
    // 锅铲翻动一次
    this._flip(pan);
  },

  _flip(pan) {
    const sp = pan.querySelector('.fx-pan__spatula');
    if (!sp) return;
    sp.classList.remove('is-flip'); void sp.offsetWidth; sp.classList.add('is-flip');
  },

  /** 进入炒制弹窗阶段：锅铲持续来回翻炒（配合三图层 is-frying 营造炒菜感） */
  startStir(wokEl) {
    const pan = wokEl && wokEl.querySelector('.fx-pan');
    if (!pan) return;
    const sp = pan.querySelector('.fx-pan__spatula');
    if (sp) { sp.classList.remove('is-flip'); sp.classList.add('is-stirring'); }
  },

  /** 停止持续翻炒（炒制结束/离场） */
  stopStir(wokEl) {
    const pan = wokEl && wokEl.querySelector('.fx-pan');
    if (!pan) return;
    const sp = pan.querySelector('.fx-pan__spatula');
    if (sp) sp.classList.remove('is-stirring');
  },

  /** 颠锅：锅 + 各层不同幅度上抛。
   *  this._tossSwap = { type, img }：本次颠锅落下时把某层素材替换为新图
   *    (如金钱蛋：鸡蛋层 chopped_eggs → cooking_eggs)，只替换一次后清除。 */
  toss(wokEl) {
    if (!wokEl) return;
    const pan = wokEl.querySelector('.fx-pan');
    wokEl.classList.remove('is-tossing'); void wokEl.offsetWidth;
    wokEl.classList.add('is-tossing');
    // 颠锅音：循环播放，时长与颠锅动画(锅上下移动 ~700ms)保持一致
    audio.loopFor('tossing', 700);
    setTimeout(() => wokEl.classList.remove('is-tossing'), 700);
    if (pan) {
      pan.querySelectorAll('.fx-layer').forEach((l, idx) => {
        l.classList.remove('is-toss'); void l.offsetWidth;
        // 各层上抛幅度(在上一版基础上再 +5%)：底层小、上层大，错落更有层次
        l.style.setProperty('--toss-h', (-(28.7 + idx * 15.4)) + 'px');
        l.classList.add('is-toss');
        setTimeout(() => l.classList.remove('is-toss'), 640);
      });
      // 颠锅高点替换素材（鸡蛋层炒熟变色）：在上抛最高点(约 280ms)换图，过渡自然
      if (this._tossSwap && this._tossSwap.img) {
        const swap = this._tossSwap; this._tossSwap = null;
        const target = pan.querySelector('.fx-layer--' + swap.type);
        if (target) setTimeout(() => { target.style.backgroundImage = url(swap.img); }, 280);
      }
      // 颠锅高点合并：清掉锅里所有食材层，替换为一张"炒好的成品"图(如辣椒炒肉)。
      //   在上抛最高点(280ms)执行，视觉上"翻一下，菜就成了一盘炒好的样子"。只生效一次。
      if (this._tossMerge && this._tossMerge.img) {
        const mg = this._tossMerge; this._tossMerge = null;
        setTimeout(() => {
          // 移除除锅铲外的所有食材层
          pan.querySelectorAll('.fx-layer').forEach((l) => l.remove());
          const merged = document.createElement('div');
          merged.className = 'fx-layer fx-layer--merged is-in is-frying';
          merged.style.zIndex = '4';
          merged.style.backgroundImage = url(mg.img);
          if (mg.scale != null) merged.style.scale = String(mg.scale);
          pan.insertBefore(merged, pan.querySelector('.fx-pan__spatula'));
        }, 280);
      }
      // 颠锅后加深一档颜色（炒熟）
      this.deepen(wokEl);
    }
  },

  /** 预约：下一次颠锅时把某炒制层替换为新素材图（炒熟变色，只生效一次）。 */
  swapOnToss(type, imgSrc) { this._tossSwap = { type, img: imgSrc }; },

  /** 预约：下一次颠锅时清空锅内所有食材层，合并为一张"炒好的成品"图（只生效一次）。 */
  mergeOnToss(imgSrc, scale) { this._tossMerge = { img: imgSrc, scale }; },

  /** 颠锅额外加深一档（叠加在炒制时间进度之上，不回退） */
  deepen(wokEl) {
    const pan = wokEl && wokEl.querySelector('.fx-pan');
    if (!pan) return;
    let lv = parseInt(pan.dataset.cook || '0', 10) + 1;
    if (lv > 4) lv = 4;
    pan.dataset.cook = String(lv);
    const timeT = parseFloat(pan.dataset.cookT || '0');
    // 颠锅额外贡献最多 +0.25，与时间进度叠加（封顶 1）
    this._applyCook(pan, Math.min(1, Math.max(timeT, lv / 4) + 0.12));
  },

  /**
   * 按炒制进度 0..1 连续加深颜色（由炒制倒计时每帧驱动），
   * 保证整段炒制过程"菜逐渐炒熟"的变色一眼可见，不依赖颠锅次数。
   * 与 deepen（颠锅猛加一档）取较深者，避免互相回退。
   */
  cookProgress(wokEl, ratio) {
    const pan = wokEl && wokEl.querySelector('.fx-pan');
    if (!pan) return;
    const r = Math.max(0, Math.min(1, ratio));
    const tossLv = parseInt(pan.dataset.cook || '0', 10) / 4;   // 颠锅累计进度
    this._applyCook(pan, Math.max(r, tossLv));
  },

  /**
   * 把 0..1 的炒熟程度换算为滤镜并应用到三图层。
   * 目标：朝棕褐微调但**保留食材本色辨识度**，并整体**提亮**做出油润光泽。
   * 关键：sepia 收得很轻（只染一点棕，不抹掉原色），brightness 反而 >1 提亮，
   *      saturate 略增让原色更鲜润；油亮高光由独立 gloss 层叠加（见 _ensureGloss）。
   */
  _applyCook(pan, t) {
    const sepia  = (t * 0.28).toFixed(3);          // 0 → 0.28  淡淡染棕，原色仍清晰可见
    const hue    = (-t * 8).toFixed(1);            // 0 → -8°   微微偏暖红
    const sat    = (1 + t * 0.30).toFixed(3);      // 1 → 1.30  原色更鲜润
    const bright = (1 + t * 0.10).toFixed(3);      // 1 → 1.10  提亮（油润反光）
    const contrast = (1 + t * 0.10).toFixed(3);    // 1 → 1.10  层次更分明
    const f = `sepia(${sepia}) hue-rotate(${hue}deg) saturate(${sat}) brightness(${bright}) contrast(${contrast})`;
    pan.querySelectorAll('.fx-layer').forEach((l) => { l.style.filter = f; });
    // 油润光泽：随炒熟程度增强的高光层
    const gloss = this._ensureGloss(pan);
    gloss.style.opacity = (0.15 + t * 0.55).toFixed(3);   // 0.15 → 0.70
    pan.dataset.cookT = t.toFixed(3);
  },

  /** 创建/获取油润高光层（柔和的斜向反光，叠在食材之上、锅铲之下） */
  _ensureGloss(pan) {
    let gloss = pan.querySelector('.fx-gloss');
    if (!gloss) {
      gloss = document.createElement('div');
      gloss.className = 'fx-gloss';
      gloss.style.opacity = '0';
      // 插到锅铲之前，保证锅铲仍在最上层
      pan.insertBefore(gloss, pan.querySelector('.fx-pan__spatula'));
    }
    return gloss;
  },

  /** 清理整个锅内炒制层 */
  clear(wokEl) {
    this._tossSwap = null;
    this._tossMerge = null;
    const pan = wokEl && wokEl.querySelector('.fx-pan');
    if (pan) pan.remove();
  },
};
