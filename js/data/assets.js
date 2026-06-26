/**
 * assets.js —— 图片素材路径集中管理（单一数据源）
 *
 * 路径基准：图片由 JS 设置为元素 background-image，相对路径相对于
 *   文档(index.html, 位于 D:/cookinggame/) 解析。
 *   实际素材位于 D:/cookinggame/picture/picture/ ，故基准为 ./picture/picture/
 *
 * 将来若搬动素材目录，只需改 ASSET_BASE 一处即可，其余调用零改动（干净替换）。
 */

export const ASSET_BASE = './picture/picture/';

/** 解析素材文件名 → 可用的图片 URL（对中文路径做百分号编码，确保 file:// 下可加载） */
export function img(name) {
  if (!name) return '';
  return encodeURI(ASSET_BASE + name);
}

/**
 * 关卡/工位用到的素材清单（文件名常量，避免散落字符串拼写错误）
 * 命名与 D:/素材/素材 下文件、Excel《图片素材对应表》完全一致。
 */
export const IMG = {
  // 工具/容器
  wok: 'wok.png',
  spatula: 'spatula.png',
  knife: 'knife.png',                                   // 案板上的菜刀（静置/装饰）
  knifeInHand: 'knife_in_hand.png',                     // 切菜时手持菜刀
  choppingBoard: 'chopping_board.png',
  plate: 'plate.png',
  dish: 'dish.png',
  bowl: 'bowl.png',
  basket: 'basket.png',
  // 食材初始
  greenPeppers: 'green_peppers.png',
  redPeppers: 'red_peppers.png',                        // 红辣椒（金钱蛋切辣椒第二段）
  meat: 'meat.png',
  eggs: 'egg.png',
  peeableEgg: 'peeable_egg.jpg',                         // 单颗带壳熟蛋(透明通道，扩展名为 jpg)，切鸡蛋的"原料"
  peeableEggs: 'peeable_eggs.png',                       // 一窝熟鸡蛋(透明)，水煮后落入"备好的菜①"
  // 切菜过程/结果
  // 注意：青椒没有单独的"被切时"中间图，切菜时下层直接用切碎图揭示；
  //       肉有"被切时(chopping_meat)"与"切好(chopped_meat)"两张。
  choppedGreenPeppers: 'cooking_green_peppers.png',    // 青椒切好后(砧板揭示成品=下锅态切丝)
  choppingGreenPeppers: 'chopping_green_peppers.png',   // 青椒被切时(逐段揭示用)
  choppingRedPeppers: 'chopped_red_peppers.png',        // 红辣椒碎屑（切红椒时每刀飞出一个）
  choppedPeppers: 'chopped_peppers.png',                // 辣椒切好后(盘中成品，青红椒混合)
  choppingMeat: 'chopping_meaat.png',                   // 肉被切时(原文件名即为 meaat)
  choppedMeat: 'chopped_meat.png',                      // 肉切好后(透明PNG，备好的菜/腌肉用)
  // 鸡蛋切菜（金钱蛋）
  choppingEgg: 'chopping_egg.png',                      // 鸡蛋被切时(逐段揭示用)
  choppedEggs: 'chopped_eggs.png',                      // 鸡蛋切好后(盘中成品)
  // 备好的菜·盘中成品（透明 PNG，叠在 dish 上）
  dishGreenPeppers: 'chopped_green_peppers.png',        // 切好的青椒（盘中）
  // 腌肉搅拌
  stirringMeat: 'stirring_meat.png',                    // 搅拌中
  saltedMeat: 'salted_meat.png',                        // 腌好(搅拌完成)
  // 炒制三图层
  cookingGarlic: 'cooking_garlic.png',                  // 蒜下锅
  cookingGreenPeppers: 'cooking_green_peppers.png',     // 辣椒下锅
  cookingMeat: 'cooking_meat.png',                      // 肉下锅
  cookingPeppers: 'cooking_peppers.png',                // 辣椒下锅(金钱蛋)
  cookingEggs: 'cooking_eggs.png',                      // 鸡蛋炒制态(颠锅后替换)
  boilingEggs: 'boiling_eggs.png',                      // 正在煮的鸡蛋(水煮中)
  slicedEgg: 'sliced_egg.png',                          // 金钱蛋成品(上菜盘)
  // 佐料/葱姜蒜（单图，备用）
  salt: 'salt.png',
  oil: 'oil.png',
  sugar: 'sugar.png',
  sauce: 'sauce.png',
  sauceSlicedEgg: 'sauce_sliced_egg.png',               // 料汁拌好的鸡蛋（⚠️素材待补：picture/picture 下暂无此文件）
  ginger: 'ginger.png',
  greenOnion: 'green_onion.png',
  // 擂辣椒皮蛋
  preservedEggs: 'preserved_eggs.png',                  // 皮蛋(盘中/擂钵成品)
  toastGreenPeppers: 'toast_green_peppers.png',         // 干烧后的虎皮青椒
  toastGreenPeppersInBeatingBowl: 'toast_green_peppers_in_beating_bowl.png',     // 虎皮青椒(已在擂钵中)
  toastPreservedEggsInBeatingBowl: 'toast_preserved_eggs_in_beating_bowl.png',   // 皮蛋(已在擂钵中)
  preservedEggsAndGreenPeppers: 'preserved_eggs_and_green_peppers.png',          // 擂好的成品(擂钵/上菜盘)
  stick: 'stick.png',                                   // 擂棒(擂动作)
  saucePeppersPreservedEggs: 'sauce_peppers_and_preserved_eggs.png',  // 料汁碗自带的擂椒皮蛋料汁
  // 成品装盘图（关卡选择缩略 / 上菜盘成品 / 菜谱详情）
  stirFriedMeatChili: 'stir-fried_meat_with_chili_peppers.png',                  // 辣椒炒肉成品(锅内替换/出菜盘)
  stirFriedMeatChiliInPlate: 'stir-fried_meat_with_chili_peppers_in_plate.png',  // 辣椒炒肉成品(已装盘)
  slicedEggInPlate: 'sliced_egg_in_plate.png',                                   // 金钱蛋成品(已装盘)
  preservedEggsAndGreenPeppersInPlate: 'preserved_eggs_and_green_peppers_in_plate.png', // 擂椒皮蛋成品(已装盘)
  dicedPepperFishHeadInPlate: 'diced_pepper_fish_head_in_plate.png',             // 剁椒鱼头(科普)
  maosBraisedPorkBellyInPlate: "Mao's_braised_pork_belly_in_plate.png",          // 毛氏红烧肉(科普)
  flavoredShrimpInPlate: 'flavored_shrimp_in_plate.png',                         // 口味虾(科普)
  xiangxiGrandmotherCuisineInPlate: "xiangxi_grandmother's_cuisine_in_plate.png",// 湘西外婆菜(科普)
  steamedMultiplePreservedHamsInPlate: 'steamed_multiple_preserved_hams_in_plate.png', // 腊味合蒸(科普)
  spicyChickenInPlate: 'spicy_chicken_in_plate.png',                             // 麻辣仔鸡(科普)
  // 六种手势教学 GIF（教程关卡用，引导玩家照着做）
  gifTap: 'tap.gif',
  gifChopping: 'chopping.gif',
  gifGrabbing: 'grabbing.gif',
  gifStirring: 'stirring.gif',
  gifPouring: 'pouring.gif',
  gifTossing: 'tossing.gif',
  // 教程关卡：电脑/摄像头方位视角图
  computerLeft: 'computer_left.png',
  computerTop: 'computer_top.png',
  computerBottom: 'computer_bottom.png',
  // 场景背景图（与 BGM 的 menu/kitchen 配对一致）
  backgroundMenu: 'background_menu.png',
  backgroundKitchen: 'background_kitchen.png',
  // Logo（菜单界面标题）
  logo: 'logo.png',
  // 退出告别背景图
  byebye: 'byebye.png',
};
