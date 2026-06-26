/**
 * main.js —— 应用入口
 * 初始化 16:9 舞台缩放，注册所有场景并启动到开始界面。
 *
 * 后续扩展指南：
 *   1) 新增界面 → 在 js/scenes/ 写一个继承 Scene 的类
 *   2) 在此 register('名字', 你的场景类)
 *   3) 在任意场景里 this.manager.go('名字', 参数) 即可跳转
 *
 * 当前已接通的路由：
 *   menu          开始界面          （MenuScene）
 *   level-select  关卡选择          （LevelSelectScene）
 *   recipe        查看菜谱          （RecipeScene）
 *   cooking       烹饪界面          （CookingScene，备菜区/烹饪区）
 */
import { initStage } from './core/stage.js';
import { SceneManager } from './core/SceneManager.js';
import { audio } from './core/audio.js';
import { prefitImages } from './core/imagefit.js';
import { IMG, img } from './data/assets.js';
import { WORLD_STATIONS } from './data/stations.js';
import { MenuScene } from './scenes/MenuScene.js';
import { LevelSelectScene } from './scenes/LevelSelectScene.js';
import { RecipeScene } from './scenes/RecipeScene.js';
import { CookingScene } from './scenes/CookingScene.js';
import { TutorialScene } from './scenes/TutorialScene.js';

// 固定 16:9 舞台并自适应缩放
initStage();

// 预加载全部音频（失败静默忽略，不影响游戏）
audio.preload();
// 浏览器禁止零交互自动播放：弹开场介绍遮罩，玩家点一下即解锁声音并起 BGM
audio.showStartOverlay();

// 进入关卡前预加载所有关卡/工位图片的 alpha 包围盒（fitImageToBox 首帧零卡顿）。
//   把 assets.js 的全部素材 + 工位用到的图都先探测一遍并缓存。
(function prewarmImages() {
  const srcs = [];
  // assets.js 里登记的全部素材
  Object.values(IMG).forEach((name) => { if (name) srcs.push(img(name)); });
  // 工位自身的 image / food / foods / bottles 图（路径已是完整 URL）
  WORLD_STATIONS.forEach((st) => {
    if (st.image) srcs.push(st.image);
    if (st.food) srcs.push(st.food);
    if (st.foods) st.foods.forEach((f) => f.img && srcs.push(f.img));
    if (st.bottles) st.bottles.forEach((b) => { const im = (b && b.image) || ''; if (im) srcs.push(im); });
  });
  prefitImages(Array.from(new Set(srcs)));
})();

const sceneRoot = document.getElementById('scene-root');
const sm = new SceneManager(sceneRoot);

sm.register('menu', MenuScene);
sm.register('level-select', LevelSelectScene);
sm.register('recipe', RecipeScene);
sm.register('cooking', CookingScene);
sm.register('tutorial', TutorialScene);

// 启动
sm.go('menu');

// 调试便利：挂到 window 方便控制台跳转
window.__game = sm;
