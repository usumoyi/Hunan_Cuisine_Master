/**
 * levels.js —— 关卡步骤流程（唯一数据源）
 *
 * 步骤字段：
 *   area    'prep'|'cook'
 *   station 工位 id（对应 stations.js）—— 玩家需选中的工位
 *   action  grabbing/chopping/stirring/pouring/tossing/tap
 *   text    任务清单文字
 *   fills   (可选) 完成本步后，把某个共享碗(备好的菜/腌肉/料汁)标记为"已盛装"
 *   empties (可选) 完成本步后，把某个共享碗标记为"已取空"
 *
 * 重要约定：
 *   - 颠锅(tossing) 不在步骤列表，而是炒制阶段(20s)内随机出现的音游式事件。
 *   - 倒油 = 在【炒锅 wok】执行 pouring（不是佐料区）。
 *   - 金钱蛋：煮好的熟蛋先放入"备好的菜"碗，切换备菜区后从该碗取出再切。
 *   - 动作时长见 ACTION_DURATION；判定无阈值（最高概率手势即算对）。
 *   - cookStart: 标记炒制阶段的起点步骤索引（此后进入 20s 炒制+随机颠锅）。
 *
 * 动画元数据 anim（可选，纯视觉，由 CookingScene 在该步完成时调用 cookfx）：
 *   { fx:'chop', raw, cutting, done, cuts }            切菜
 *   { fx:'stir', stir, done }                          搅拌
 *   { fx:'pour', state:'liquid'|'solid', bottle, color }  倒调料
 *   { fx:'cook', layer:'garlic'|'meat'|'pepper', img }    炒制下锅一图层
 */

import { img, IMG } from './assets.js';

export const ACTIONS = {
  grabbing: { label: '取', icon: '✋', gesture: '抓取' },
  chopping: { label: '切', icon: '🔪', gesture: '切菜' },
  stirring: { label: '搅', icon: '🥄', gesture: '搅拌' },
  pouring:  { label: '倒', icon: '🫗', gesture: '倒入' },
  tossing:  { label: '颠锅', icon: '🔥', gesture: '颠锅' },
  tap:      { label: '上菜', icon: '🍽️', gesture: '点击' },
};

/** 动作持续时长（毫秒）—— 需保持对应手势这么久才算完成 */
export const ACTION_DURATION = {
  grabbing: 1000,
  chopping: 3000,
  stirring: 2000,
  pouring: 2000,
  tossing: 800,   // 颠锅事件内单次反应（音游限时另算）
  tap: 300,
};

/** 炒制阶段总时长（毫秒）：进入炒制后倒计时，期间随机弹颠锅，结束走"上菜" */
export const COOK_PHASE_MS = 20000;

export const LEVELS = {
  // 关卡一：辣椒炒肉
  larou: {
    id: 'larou',
    name: '辣椒炒肉',
    // 炒制颠锅后把锅里所有食材合并为"炒好的辣椒炒肉"成品；炒制完成出菜盘出现同一成品。
    tossMerge: { img: img(IMG.stirFriedMeatChili), scale: 1.15 },
    platedDish: img(IMG.stirFriedMeatChili),
    steps: [
      { area: 'prep', station: 'ing-chili', action: 'grabbing', text: '取青椒放到砧板',
        grabFly: { from: 'ing-chili', to: 'board', img: img(IMG.greenPeppers), land: true, slot: 'grab', pad: 0.34 } },
      { area: 'prep', station: 'board', action: 'chopping', text: '切青椒', fills: 'prepped-1', fillFood: img(IMG.dishGreenPeppers),
        anim: { fx: 'chop', raw: img(IMG.greenPeppers), cutting: img(IMG.choppingGreenPeppers), done: img(IMG.choppedGreenPeppers), cuts: 4, knife: img(IMG.knifeInHand), fitGrab: true, fitPad: 0.34, rotate: true } },
      { area: 'prep', station: 'ing-pork', action: 'grabbing', text: '取猪肉放到砧板',
        grabFly: { from: 'ing-pork', to: 'board', img: img(IMG.meat), land: true, slot: 'grab', pad: 0.34 } },
      { area: 'prep', station: 'board', action: 'chopping', text: '切肉', fills: 'prepped-2', fillFood: img(IMG.choppedMeat),
        anim: { fx: 'chop', raw: img(IMG.meat), cutting: img(IMG.choppingMeat), done: img(IMG.choppedMeat), cuts: 4, knife: img(IMG.knifeInHand), fitGrab: true, fitPad: 0.34 } },
      { area: 'prep', station: 'marinated', action: 'stirring', text: '腌肉', fills: 'marinated', fillFood: img(IMG.saltedMeat), empties: 'prepped-2',
        anim: { fx: 'stir', stir: img(IMG.stirringMeat), done: img(IMG.saltedMeat) } },
      { area: 'cook', station: 'wok', action: 'pouring', text: '倒油进炒锅',
        anim: { fx: 'pour', state: 'liquid', into: 'wok', bottleImg: img(IMG.oil), bottle: '🛢️', color: 'rgba(245,205,80,0.92)' } },
      { area: 'cook', station: 'aromatics', action: 'grabbing', text: '油热下蒜爆香',
        anim: { fx: 'cook', layer: 'garlic', img: img(IMG.cookingGarlic), scale: 1.21 } },
      { area: 'cook', station: 'prepped-1', action: 'grabbing', text: '取切好的青椒下锅', empties: 'prepped-1',
        grabFly: { from: 'prepped-1', to: 'wok', img: img(IMG.dishGreenPeppers), size: 96 },
        anim: { fx: 'cook', layer: 'pepper', img: img(IMG.cookingGreenPeppers), scale: 1.21 } },
      { area: 'cook', station: 'marinated', action: 'grabbing', text: '取腌好的肉下锅', empties: 'marinated',
        grabFly: { from: 'marinated', to: 'wok', img: img(IMG.saltedMeat), size: 96 },
        anim: { fx: 'cook', layer: 'meat', img: img(IMG.cookingMeat), scale: 1.21 } },
      { area: 'cook', station: 'seasoning', action: 'pouring', text: '加盐调味',
        anim: { fx: 'pour', state: 'solid', into: 'wok', bottleImg: img(IMG.salt), bottle: '🧂', color: 'rgba(255,255,255,0.95)' } },
      // ↑ cookStart 之后进入 20s 炒制阶段（随机颠锅），结束自动走"上菜"
      { area: 'cook', station: 'plate', action: 'tap', text: '装盘上菜' },
    ],
    cookStart: 10,   // 索引 10 = 装盘上菜；炒制阶段在到达它之前触发
  },

  // 关卡二：擂辣椒皮蛋（无炒制颠锅环节）· 全套抓取/干烧/擂动画
  //  - 料汁碗开局自带 sauce_peppers_and_preserved_eggs（initBowls）。
  //  - 取辣椒/皮蛋：green_peppers / preserved_eggs 从篮飞入①/②号碗(fillBowl)。
  //  - 取辣椒下锅干烧：green_peppers 从①号碗飞入锅停留→渐变 toast_green_peppers(同位等大)。
  //  - 烧好辣椒入擂钵：toast_green_peppers 从锅飞入擂钵→落地显示 toast_green_peppers_in_beating_bowl。
  //  - 取皮蛋入擂钵：toast_preserved_eggs_in_beating_bowl 从②号碗飞入擂钵，叠在青椒层之上(z)。
  //  - 擂：擂棒反复捣压→擂钵出现 preserved_eggs_and_green_peppers 停留→消失→出菜盘出现成品。
  'leijiao-pidan': {
    id: 'leijiao-pidan',
    name: '擂辣椒皮蛋',
    initBowls: [
      { id: 'sauce', food: img(IMG.saucePeppersPreservedEggs) },   // 料汁碗自带擂椒皮蛋料汁
    ],
    steps: [
      // 1) 取辣椒：green_peppers 从篮飞入①号碗
      { area: 'prep', station: 'ing-chili', action: 'grabbing', text: '取辣椒放入「备好的菜①」',
        grabFly: { from: 'ing-chili', to: 'prepped-1', img: img(IMG.greenPeppers), land: true, fillBowl: true, size: 84 } },
      // 2) 取皮蛋：preserved_eggs 从篮飞入②号碗
      { area: 'prep', station: 'ing-pidan', action: 'grabbing', text: '取皮蛋放入「备好的菜②」',
        grabFly: { from: 'ing-pidan', to: 'prepped-2', img: img(IMG.preservedEggs), land: true, fillBowl: true, size: 84 } },
      // 3) 取备好的辣椒下锅干烧：①号碗清空；青椒从①号碗飞入锅，停留后渐变成虎皮青椒(同位等大)
      { area: 'cook', station: 'prepped-1', action: 'grabbing', text: '取备好的辣椒下锅干烧', empties: 'prepped-1',
        grabFly: { from: 'prepped-1', to: 'wok', img: img(IMG.greenPeppers), land: true, slot: 'chili', pad: 0.28, dy: -15,
          morphTo: img(IMG.toastGreenPeppers), morphDelay: 1000 } },
      // 4) 烧好的辣椒放入擂钵：虎皮青椒从锅飞入擂钵→消失→擂钵出现 toast_green_peppers_in_beating_bowl(不溢出)
      { area: 'cook', station: 'mortar', action: 'grabbing', text: '烧好的辣椒放入擂钵', hideFood: 'wok',
        grabFly: { from: 'wok', to: 'mortar', img: img(IMG.toastGreenPeppers), land: true, slot: 'a', z: 2,
          landImg: img(IMG.toastGreenPeppersInBeatingBowl), pad: 0.22, size: 90 } },
      // 5) 取备好的皮蛋放入擂钵：皮蛋(擂钵版)从②号碗飞入擂钵并保留，图层在青椒之上(z 更高)
      { area: 'cook', station: 'prepped-2', action: 'grabbing', text: '取备好的皮蛋放入擂钵', empties: 'prepped-2',
        grabFly: { from: 'prepped-2', to: 'mortar', img: img(IMG.toastPreservedEggsInBeatingBowl), land: true, slot: 'b', z: 3, pad: 0.22, size: 90 } },
      // 加调料：端起料汁碗(bowl+料汁一起倾斜)倒入擂钵，碗内料汁消失
      { area: 'cook', station: 'sauce', action: 'pouring', text: '加调料入擂钵', empties: 'sauce',
        anim: { fx: 'pour', state: 'liquid', into: 'mortar', bowlImg: img(IMG.bowl), bottleImg: img(IMG.saucePeppersPreservedEggs), color: 'rgba(120,70,40,0.9)' } },
      // 6) 擂：擂棒反复捣压→擂钵出现成品停留→消失→出菜盘出现成品
      { area: 'cook', station: 'mortar', action: 'stirring', text: '擂！',
        anim: { fx: 'pound', stick: img(IMG.stick), duration: 2600, result: img(IMG.preservedEggsAndGreenPeppers), resultPad: 0.26, holdMs: 1500 } },
      { area: 'cook', station: 'plate', action: 'tap', text: '装盘上菜' },
    ],
    cookStart: -1,   // 无炒制阶段
  },

  // 关卡三：金钱蛋 · 全套动画
  //  - initWokWater：开局炒锅内 CSS 蓝色高透明水效。
  //  - tossSwap：炒制颠锅时把鸡蛋层 chopped_eggs 替换为 cooking_eggs。
  //  - platedDish：炒制完成后出菜盘出现 sliced_egg(上菜前)。
  //  炒制双图层：第一步辣椒(cooking_peppers, 底层)，第二步鸡蛋(chopped_eggs, 上层)。
  jinqiandan: {
    id: 'jinqiandan',
    name: '金钱蛋',
    initWokWater: true,
    tossSwap: { type: 'egg', img: img(IMG.cookingEggs) },
    platedDish: img(IMG.slicedEgg),
    steps: [
      // 1) 取生鸡蛋 → 屏幕悬浮一个生鸡蛋(随视图切换始终可见)
      { area: 'prep', station: 'ing-egg', action: 'grabbing', text: '取生鸡蛋',
        floatSpawn: { img: img(IMG.eggs), size: 110 } },
      // 2) 生鸡蛋下锅水煮：本步开始(手势正确)悬浮蛋即飞入锅并消失→锅内 boiling_eggs 停留→消失→①号碗出现 peeable_eggs
      { area: 'cook', station: 'wok', action: 'grabbing', text: '生鸡蛋下锅水煮',
        boilSeq: { boiling: img(IMG.boilingEggs), boilMs: 2600,
          fills: 'prepped-1', fillFood: img(IMG.peeableEggs) } },
      // 3) 取出备好的熟鸡蛋：一个 peeable_egg 从①号碗飞到砧板并保留(与切鸡蛋合一)；①号碗清空
      { area: 'prep', station: 'prepped-1', action: 'grabbing', text: '取出备好的熟鸡蛋', empties: 'prepped-1',
        grabFly: { from: 'prepped-1', to: 'board', img: img(IMG.peeableEgg), land: true, slot: 'grab', pad: 0.34 } },
      // 切鸡蛋：刀切动画(与落地熟蛋等大 fitGrab)；peeable_egg/chopping_egg 透明通道 opaque:false
      { area: 'prep', station: 'board', action: 'chopping', text: '切鸡蛋', fills: 'prepped-2', fillFood: img(IMG.choppedEggs),
        anim: { fx: 'chop', raw: img(IMG.peeableEgg), cutting: img(IMG.choppingEgg), done: img(IMG.choppedEggs), cuts: 4, knife: img(IMG.knifeInHand), opaque: false, fitGrab: true, fitPad: 0.34, rotate: true } },
      // 4) 取辣椒放到砧板：青椒+红椒从篮飞到砧板并保留，切辣椒开始时消失
      { area: 'prep', station: 'ing-chili', action: 'grabbing', text: '取辣椒放到砧板',
        grabFly: [
          { from: 'ing-chili', to: 'board', img: img(IMG.greenPeppers), land: true, slot: 'grab-g', pad: 0.4, dx: -14, dy: -4 },
          { from: 'ing-chili', to: 'board', img: img(IMG.redPeppers),   land: true, slot: 'grab-r', pad: 0.4, dx: 16, dy: 6 },
        ] },
      // 切辣椒两段(青→红)，砧板上抓取的青红椒移交切菜，成品 chopped_peppers 落入③号碗
      { area: 'prep', station: 'board', action: 'chopping', text: '切辣椒', fills: 'prepped-3', fillFood: img(IMG.choppedPeppers),
        anim: { fx: 'chopSeq', cuts: 4, knife: img(IMG.knifeInHand), done: img(IMG.choppedPeppers), clearGrab: ['grab-g', 'grab-r'], rotate: true, segments: [
          { raw: img(IMG.greenPeppers), cutting: img(IMG.choppingGreenPeppers), opaque: false },
          { raw: img(IMG.redPeppers),   cutting: img(IMG.choppingRedPeppers),   opaque: false },
        ] } },
      // 料汁碗倒料汁：油→盐→糖→酱依次倒入；全部倒完后碗内出现 sauce_sliced_egg
      { area: 'prep', station: 'sauce', action: 'pouring', text: '料汁碗里倒料汁', fills: 'sauce', fillFood: img(IMG.sauceSlicedEgg),
        anim: { fx: 'pourSeq', into: 'sauce', bottles: [
          { state: 'liquid', bottleImg: img(IMG.oil),   bottle: '🛢️', color: 'rgba(245,205,80,0.92)' },
          { state: 'solid',  bottleImg: img(IMG.salt),  bottle: '🧂', color: 'rgba(255,255,255,0.95)' },
          { state: 'solid',  bottleImg: img(IMG.sugar), bottle: '🍬', color: 'rgba(245,240,225,0.95)' },
          { state: 'liquid', bottleImg: img(IMG.sauce), bottle: '🫙', color: 'rgba(110,60,30,0.92)' },
        ] } },
      // 搅拌料汁：sauce_sliced_egg 旋转
      { area: 'prep', station: 'sauce', action: 'stirring', text: '搅拌料汁', fills: 'sauce',
        anim: { fx: 'stir', stir: img(IMG.sauceSlicedEgg), done: img(IMG.sauceSlicedEgg), duration: 2400 } },
      // 倒油进炒锅：沿用辣椒炒肉倒油动画；同时把开局的水效淡出
      { area: 'cook', station: 'wok', action: 'pouring', text: '倒油进炒锅', clearWokWater: true,
        anim: { fx: 'pour', state: 'liquid', into: 'wok', bottleImg: img(IMG.oil), bottle: '🛢️', color: 'rgba(245,205,80,0.92)' } },
      // 5) 取切好的辣椒下锅：cooking_peppers 从③号碗飞入锅并保留(辣椒图层置顶 z:5)
      { area: 'cook', station: 'prepped-3', action: 'grabbing', text: '取切好的辣椒放入锅中', empties: 'prepped-3',
        grabFly: { from: 'prepped-3', to: 'wok', img: img(IMG.cookingPeppers), size: 96 },
        anim: { fx: 'cook', layer: 'pepper', img: img(IMG.cookingPeppers), z: 5, scale: 1.1 } },
      // 6) 取熟鸡蛋片下锅：chopped_eggs 从②号碗飞入锅并保留(鸡蛋图层在辣椒之下 z:2)。
      //    bgX:75 把鸡蛋层向右移(50%→75%)，使其完全落在锅中。
      { area: 'cook', station: 'prepped-2', action: 'grabbing', text: '取熟鸡蛋片下锅', empties: 'prepped-2',
        grabFly: { from: 'prepped-2', to: 'wok', img: img(IMG.choppedEggs), size: 96 },
        anim: { fx: 'cook', layer: 'egg', img: img(IMG.choppedEggs), z: 2, scale: 1.1, bgX: 75 } },
      // 7) 倒料汁进炒锅：端起料汁碗(bowl+sauce_sliced_egg 一起倾斜)倒入锅
      { area: 'cook', station: 'sauce', action: 'pouring', text: '倒料汁进炒锅', empties: 'sauce',
        anim: { fx: 'pour', state: 'liquid', into: 'wok', bowlImg: img(IMG.bowl), bottleImg: img(IMG.sauceSlicedEgg), color: 'rgba(150,90,50,0.9)' } },
      // ↑ cookStart 之后 20s 炒制（随机颠锅，鸡蛋层换 cooking_eggs），结束出菜盘出现 sliced_egg 再上菜
      { area: 'cook', station: 'plate', action: 'tap', text: '装盘上菜' },
    ],
    cookStart: 12,
  },
};

/** 取关卡数据；找不到时回退到辣椒炒肉 */
export function getLevel(id) {
  return LEVELS[id] || LEVELS.larou;
}
