/**
 * stations.js —— 工位目录（单一世界坐标系）· 按原型图重排 v4
 *
 * 单一世界坐标系（修复"切换时重复出现腌肉/料汁"）：
 *   - 世界宽 1800，可视窗口宽 1000（右侧 248 给"任务清单"竹简，二者不重叠）。
 *   - 备菜区视图：translateX(0)   → 显示世界 [0, 1000]
 *   - 烹饪区视图：translateX(-800) → 显示世界 [800, 1800]
 *   - 共享碗（备好的菜×3 / 腌肉碗 / 料汁碗）落在重合区 x≈880，只渲染一份：
 *       · 备菜区里出现在砧板右侧；· 烹饪区里出现在炒锅左侧（"走过去"逻辑）。
 *
 * 原型图对应（2026-06-19）：
 *   备菜区：左=佐料排+葱姜蒜(圆)+6 个扇形食材盘；中=菜刀(装饰)+砧板(大);
 *           右=备好的菜①②③(方)+腌肉碗(椭圆)+料汁碗(椭圆)。
 *   烹饪区：左=同一组共享碗；中=圆形炒锅(带手柄)+擂钵(圆);
 *           中右=出菜盘(大圆)；右上=佐料排+葱姜蒜(圆)。
 *   "目前执行的动作/识别状态"并入右侧任务面板顶部（不再用左下浮窗），
 *   因此左下角空出给原型里的食材盘/碗。
 *
 * 字段：id / name / icon / image / x / y / w / h（世界坐标，中心锚点）
 *   areas   属于哪些视图（决定可否被导航选中）
 *   kind    ingredient | shared | smart | tool | plate
 *   shape   视觉形状：fan(扇形) | circle | oval | rect | wok | plate | board | rack
 *   chipShape 'round'(葱姜蒜圆章) | 'box'(佐料方章)  —— 仅 smart 用
 *   deco    true=纯装饰，不可导航（如菜刀）
 *   slotState 'empty'/'filled' 共享碗状态，运行时由 CookingScene 切换
 *
 * 布局自检：所有工位底边 (y + h/2) ≤ 632，确保完整落在视口(高656)内。
 */

export const WORLD_W = 1800;
export const VIEW_W = 1000;
export const AREA_OFFSET = { prep: 0, cook: -800 };   // translateX

const PICTURE_BASE = './picture/picture/';
const PIC = {
  basket: `${PICTURE_BASE}basket.png`,
  egg: `./assets/images/egg_cut.png`,                    // 散装鸡蛋(已抠黑底→透明PNG)
  greenPeppers: `${PICTURE_BASE}green_peppers.png`,
  redPeppers: `${PICTURE_BASE}red_peppers.png`,         // 红辣椒(透明通道，fitImageToBox 自动裁留白)
  meat: `${PICTURE_BASE}meat.png`,
  dish: `${PICTURE_BASE}dish.png`,
  knife: `${PICTURE_BASE}knife.png`,
  wok: `${PICTURE_BASE}wok.png`,
  salt: `${PICTURE_BASE}salt.png`,
  oil: `${PICTURE_BASE}oil.png`,
  sugar: `${PICTURE_BASE}sugar.png`,
  sauce: `${PICTURE_BASE}sauce.png`,
  greenOnion: `${PICTURE_BASE}green_onion.png`,
  ginger: `${PICTURE_BASE}ginger.png`,
  garlic: `${PICTURE_BASE}garlic.png`,
  bowl: `${PICTURE_BASE}bowl.png`,
  plate: `${PICTURE_BASE}plate.png`,
  preservedEggs: `${PICTURE_BASE}preserved_eggs.png`,   // 皮蛋(透明通道 PNG)
  beatingBowl: `${PICTURE_BASE}beating_bowl.png`,        // 擂钵替代：捣碗(透明背景)
};

const ING_BASKET = PIC.basket;

export const WORLD_STATIONS = [
  // ===== 备菜区专属（左侧 x 30..300）=====
  { id: 'seasoning-prep', name: '佐料', icon: '🧂', image: '', x: 158, y: 96,  w: 248, h: 80, kind: 'smart', shape: 'rack', chipShape: 'box',   bottles: [{ label: '盐', image: PIC.salt }, { label: '油', image: PIC.oil }, { label: '糖', image: PIC.sugar }, { label: '酱', image: PIC.sauce }], areas: ['prep'] },
  { id: 'aromatics-prep', name: '葱姜蒜', icon: '🧄', image: '', x: 158, y: 190, w: 248, h: 80, kind: 'smart', shape: 'rack', chipShape: 'round', bottles: [{ label: '葱', image: PIC.greenOnion }, { label: '姜', image: PIC.ginger }, { label: '蒜', image: PIC.garlic }], areas: ['prep'] },
  // 6 个食材篮（2 列 3 行）
  //   竹篮(basket) + 食材本体(food/foods)分层叠放：food 在篮内居中、按真实尺寸缩放，
  //   模拟"食材摆在篮子里"的俯视效果。foodOnDark=true 表示该图为黑底，需 screen 去黑。
  //   foods=[{img,scale,dx,dy}] 支持篮内并排多种食材(dx/dy 为相对篮宽/高的偏移%)。
  { id: 'ing-chili', name: '辣椒',   icon: '🌶️', image: ING_BASKET, foods: [
      { img: PIC.greenPeppers, scale: 0.52, dx: -18, dy: 0 },
      { img: PIC.redPeppers,   scale: 0.42, dx: 20,  dy: 2 },
    ], x: 90,  y: 300, w: 96, h: 96, kind: 'ingredient', shape: 'circle', areas: ['prep'] },
  { id: 'ing-pork',  name: '生猪肉', icon: '🥩', image: ING_BASKET, food: PIC.meat,         foodScale: 0.60, x: 226, y: 300, w: 96, h: 96, kind: 'ingredient', shape: 'circle', areas: ['prep'] },
  { id: 'ing-egg',   name: '生鸡蛋', icon: '🥚', image: ING_BASKET, foods: [
      { img: PIC.egg, scale: 0.60, dx: 0, dy: 6 },
    ], x: 90,  y: 404, w: 96, h: 96, kind: 'ingredient', shape: 'circle', areas: ['prep'] },
  { id: 'ing-pidan', name: '皮蛋',   icon: '🥚', image: ING_BASKET, food: PIC.preservedEggs, foodScale: 0.64, x: 226, y: 404, w: 96, h: 96, kind: 'ingredient', shape: 'circle', areas: ['prep'] },
  { id: 'ing-x1',    name: '',       icon: '',   image: ING_BASKET, x: 90,  y: 508, w: 96, h: 96, kind: 'ingredient', shape: 'circle', empty: true, areas: ['prep'] },
  { id: 'ing-x2',    name: '',       icon: '',   image: ING_BASKET, x: 226, y: 508, w: 96, h: 96, kind: 'ingredient', shape: 'circle', empty: true, areas: ['prep'] },
  // 菜刀（装饰，不可选中）+ 砧板（核心大工位；略缩小并右移，拉开与食材区距离）
  { id: 'knife-deco', name: '菜刀', icon: '🔪', image: PIC.knife, x: 445, y: 178, w: 255, h: 99, kind: 'tool', shape: 'rect', deco: true, areas: ['prep'] },
  { id: 'board', name: '砧板', icon: '🪵', image: './picture/picture/chopping_board.png', x: 560, y: 425, w: 420, h: 270, big: true, kind: 'tool', shape: 'board', areas: ['prep'] },

  // ===== 共享区（重合区，两视图各显示一次）=====
  // 注意：这些是【同一个元素】，备菜区在砧板右侧、烹饪区在炒锅左侧都看到它。
  // 右移上限受"备菜区视图(viewport 宽1000)内必须完整可见"约束：中心 x=915 时
  //   最宽的腌肉碗(160) 右缘=995≤1000；再右就会被裁。故取 915（已是最右安全位）。
  { id: 'prepped-1', name: '备好的菜①', icon: '🥬', image: PIC.dish, x: 915, y: 96,  w: 152, h: 80, kind: 'shared', shape: 'rect', slotState: 'empty', areas: ['prep', 'cook'] },
  { id: 'prepped-2', name: '备好的菜②', icon: '🍜', image: PIC.dish, x: 915, y: 186, w: 152, h: 80, kind: 'shared', shape: 'rect', slotState: 'empty', areas: ['prep', 'cook'] },
  { id: 'prepped-3', name: '备好的菜③', icon: '🍲', image: PIC.dish, x: 915, y: 276, w: 152, h: 80, kind: 'shared', shape: 'rect', slotState: 'empty', areas: ['prep', 'cook'] },
  { id: 'marinated', name: '腌肉碗',     icon: '🥓', image: PIC.bowl, x: 915, y: 392, w: 160, h: 104, kind: 'shared', shape: 'oval', slotState: 'empty', areas: ['prep', 'cook'] },
  { id: 'sauce',     name: '料汁碗',     icon: '🥣', image: PIC.bowl, x: 915, y: 512, w: 148, h: 96,  kind: 'shared', shape: 'oval', slotState: 'empty', areas: ['prep', 'cook'] },

  // ===== 烹饪区专属（世界 x 960..1760；烹饪视图 screen = world-800）=====
  // 整体右移，重新核算边界确保互不重叠（screen 坐标范围见各行注释）
  // 炒锅：圆形大锅 + 手柄（CSS 绘制）  screen x[280,580] y[145,435]
  { id: 'wok', name: '炒锅', icon: '🍳', image: PIC.wok, x: 1230, y: 290, w:400, h:390, big: true, kind: 'tool', shape: 'wok', areas: ['cook'] },
  // 佐料排 + 葱姜蒜（右上，继续右移）  screen x[695,945]
  { id: 'seasoning', name: '佐料', icon: '🧂', image: '', x: 1620, y: 150, w: 250, h: 78, kind: 'smart', shape: 'rack', chipShape: 'box',   bottles: [{ label: '盐', image: PIC.salt }, { label: '油', image: PIC.oil }, { label: '糖', image: PIC.sugar }, { label: '酱', image: PIC.sauce }], areas: ['cook'] },
  { id: 'aromatics', name: '葱姜蒜', icon: '🧄', image: '', x: 1620, y: 248, w: 250, h: 78, kind: 'smart', shape: 'rack', chipShape: 'round', bottles: [{ label: '葱', image: PIC.greenOnion }, { label: '姜', image: PIC.ginger }, { label: '蒜', image: PIC.garlic }], areas: ['cook'] },
  // 擂钵（用捣碗 beating_bowl 实物图替代；炒锅右下，继续右移）screen x[522,678] y[462,618]
  //   走图片模式(.station--img)：发光特效沿碗体 alpha 轮廓，与其他图片工位一致
  { id: 'mortar', name: '擂钵', icon: '🪨', image: PIC.beatingBowl, x: 1400, y: 540, w: 156, h: 156, kind: 'tool', shape: 'circle', areas: ['cook'] },
  // 出菜盘（大陶瓷圆，中右下）screen x[724,936] y[394,606]
  { id: 'plate', name: '出菜盘', icon: '🍽️', image: PIC.plate, x: 1630, y: 500, w: 212, h: 212, kind: 'plate', shape: 'plate', areas: ['cook'] },
];

/** 某视图下可导航的工位（含共享区；排除空位与装饰） */
export function navigableStations(area) {
  return WORLD_STATIONS.filter((s) => s.areas.includes(area) && !s.empty && !s.deco);
}

/** 按 id 取工位 */
export function getStation(id) {
  return WORLD_STATIONS.find((s) => s.id === id);
}

/** 视图默认选中工位（中央的砧板 / 炒锅） */
export const DEFAULT_FOCUS = { prep: 'board', cook: 'wok' };
