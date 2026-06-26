# 湘菜大师（Hunan Food Master）· 项目说明文档

> 本文档面向 **AI / 新接手的开发者**：读完即可理解整个项目的结构、运行方式、数据驱动设计与扩展方法，无需逐行阅读源码。
> 最后更新：2026-06-24

---

## 1. 项目是什么

一个**基于手势识别的湘菜烹饪小游戏**（纯前端、原生 JS、无构建工具）。玩家选择菜品后进入"备菜区 / 烹饪区"，对着摄像头做出**切菜 / 搅拌 / 颠锅 / 抓取 / 倒入 / 点击**六种手势完成烹饪步骤。每一步都有对应的视觉动画（切菜刀切、食材飞行、下锅翻炒、颠锅、倒料汁等）。

- **技术栈**：原生 ES Module（无打包工具）、HTML/CSS、MediaPipe Hands + ONNX Runtime Web（手势识别）。
- **运行方式**：静态站点。直接用任意静态服务器托管根目录即可（见 §3）。
- **手势是增强而非必需**：摄像头不可用 / 依赖未加载时，自动回退为 **Enter 键**操作，游戏照常可玩。
- **语言/受众**：界面中文，主题为湖南菜（湘菜）。

---

## 2. 目录结构总览

```
D:/cookinggame/
├── index.html              # 入口页：引入 CDN 依赖 + 舞台 DOM + js/main.js
├── server.js               # 可选的 Node 静态服务器（也可用任意静态服务器）
├── model.onnx              # 手势识别 ONNX 模型（6 分类）
├── css/
│   └── style.css           # 全部样式与动画关键帧（单文件，~1600 行）
├── js/
│   ├── main.js             # 应用入口：初始化舞台、注册场景、启动到 menu
│   ├── core/               # 引擎层（与具体游戏内容无关，可复用）
│   │   ├── stage.js            # 16:9 固定舞台 + 自适应缩放
│   │   ├── Scene.js            # 场景基类（生命周期 enter/exit/onInput）
│   │   ├── SceneManager.js     # 场景注册/路由/输入转发
│   │   ├── InputManager.js     # 键盘 → 语义动作(up/down/left/right/confirm/tab1/tab2/back)
│   │   ├── GestureManager.js   # 手势识别核心（摄像头→MediaPipe→ONNX→6分类）
│   │   ├── gesture.js          # 全局手势单例 GestureHub + 菜单 tap 确认辅助
│   │   ├── hud.js              # 底部操作提示条
│   │   ├── progress.js         # localStorage 通关/教程进度
│   │   ├── placeholder.js      # 图片占位（加载中/无图回退色块）
│   │   ├── imagefit.js         # ★透明 PNG「物体精准对齐占位框」适配器（关键工具）
│   │   └── cookfx.js           # ★烹饪动画引擎（切/搅/倒/擂/炒制图层/颠锅）
│   ├── data/               # ★数据驱动层（改这里就能改玩法，无需动引擎）
│   │   ├── assets.js           # 图片素材文件名常量表 IMG + img() 路径解析
│   │   ├── dishes.js           # 菜品目录（可玩/科普）+ 湘菜简介
│   │   ├── stations.js         # 工位（食材篮/砧板/炒锅/擂钵/碗…）世界坐标布局
│   │   └── levels.js           # ★关卡步骤流程（每道菜怎么做，逐步骤+动画元数据）
│   └── scenes/             # 场景层（每个界面一个类，继承 Scene）
│       ├── MenuScene.js        # 开始界面
│       ├── LevelSelectScene.js # 关卡选择
│       ├── RecipeScene.js      # 菜谱科普
│       ├── TutorialScene.js    # 手势教程
│       ├── CookingScene.js     # ★核心：烹饪界面（备菜区+烹饪区，最复杂）
│       └── StubScene.js        # 占位场景
├── picture/picture/        # ★全部美术素材（PNG 透明图为主）
├── assets/images/          # 少量额外素材（egg_cut.png 等）
├── tools/                  # 辅助脚本
├── anim-test.html          # 动画调试页
├── basket-test.html        # 食材篮调试页
├── PROJECT_GUIDE.md        # 本文档
└── BUGFIX-2026-06-15.md    # 历史修复记录
```

**★ 标记的是理解项目最重要的文件。** 想改玩法/动画，95% 的情况只需动 `js/data/` 和 `js/core/cookfx.js`。

---

## 3. 如何运行

项目是纯静态站点，**必须通过 HTTP 服务器访问**（ES Module + 摄像头权限不能用 `file://`）。

```bash
# 方式一：Python（推荐，无依赖）
cd D:/cookinggame
python -m http.server 8765
# 浏览器打开 http://127.0.0.1:8765/index.html

# 方式二：项目自带的 Node 服务器
node server.js
```

- **手势识别依赖**通过 CDN 在 `index.html` 引入（MediaPipe `Hands`/`Camera`、`onnxruntime-web`），需要联网首次加载。
- 无摄像头 / 拒绝授权 / 离线 → 自动回退 Enter 键，不影响流程。
- **没有构建步骤**，改完源码刷新浏览器即可。语法自检可用：`node --check js/xxx.js`。

---

## 4. 整体架构与数据流

```
                index.html (CDN依赖 + #scene-root + #hint-bar + <video>)
                       │
                  js/main.js  ── initStage() 固定16:9舞台
                       │       ── new SceneManager(#scene-root)
                       │       ── register('menu'/'level-select'/'recipe'/'cooking'/'tutorial')
                       │       ── go('menu')
                       ▼
        ┌──────────────────────────────────────────────┐
        │  SceneManager（场景路由）                       │
        │   - go(name, params) 切场景（退旧→建新→enter）   │
        │   - InputManager 的按键 → 当前场景.onInput()     │
        └──────────────────────────────────────────────┘
                       │ 各场景继承 Scene 基类
        ┌──────────────┴───────────────┐
        ▼                              ▼
   菜单类场景                      CookingScene（核心）
 (Menu/LevelSelect/                   │
  Recipe/Tutorial)                    │ 读取 data 层：
   - WASD/Enter 导航                   │   dishes.js → 选哪道菜
   - tap 手势=确认                     │   levels.js → 这道菜的步骤序列(+动画元数据)
                                       │   stations.js → 工位世界坐标布局
                                       │   assets.js → 图片路径
                                       │
                                       │ 每步完成时：
                                       │   gesture.js（手势状态）判定是否完成
                                       │   cookfx.js 播放该步 anim 动画
                                       │   imagefit.js 把透明PNG精准摆进工位
                                       ▼
                                 progress.js（通关存档）
```

**核心设计哲学：数据驱动。** 引擎层（core）只提供"能力"（播放某种动画、识别手势、摆放图片），**具体每道菜怎么做、放什么图、播什么动画，全部写在 `js/data/levels.js` 的步骤数据里**。新增/修改菜品基本不用碰引擎代码。

---

## 5. 关键概念详解

### 5.1 场景系统（core/Scene.js + SceneManager.js）

- 每个界面 = 一个继承 `Scene` 的类，实现 `render()`（返回根 DOM）和 `onInput(action)`（处理导航）。
- 生命周期：`enter(params)` → `onEnter()` → …运行… → `onExit()` → `exit()`。
- 跳转：`this.manager.go('cooking', { dish: {...} })`，参数通过 `this.params` 取用。
- 已注册路由：`menu` / `level-select` / `recipe` / `cooking` / `tutorial`（见 main.js）。
- 调试：控制台 `window.__game.go('cooking', { dish: { id:'jinqiandan' } })` 可直接跳关。

### 5.2 输入系统（core/InputManager.js）

把物理按键翻译成**语义动作**，再广播给当前场景：

| 按键 | 语义动作 |
|------|---------|
| W / A / S / D | up / left / down / right |
| Enter | confirm |
| 数字 1 / 2 | tab1 / tab2（备菜区/烹饪区切换） |
| Esc | back |

场景只关心语义动作，不关心具体按键。

### 5.3 手势识别（core/GestureManager.js + gesture.js）

- **流程**：摄像头帧 → MediaPipe Hands 提取 21 个手部关键点 → 规则特征(36)+关键点(63)+裁剪图(3×224×224) → ONNX 模型 → 6 分类 softmax → 稳定化 → 暴露 `stable`(稳定手势中文名) / `confidence` / `handPresent`。
- **6 种手势**（`GESTURE_CLASSES`）：`切菜 / 搅拌 / 颠锅 / 抓取 / 倒入 / 点击`。
- **动作↔手势映射**（`ACTION_TO_GESTURE`）：
  | 关卡动作 action | 手势 | 含义 |
  |------|------|------|
  | `chopping` | 切菜 | 切 |
  | `stirring` | 搅拌 | 搅 / 擂 |
  | `tossing` | 颠锅 | 颠锅（炒制阶段限时事件） |
  | `grabbing` | 抓取 | 取 / 下锅 |
  | `pouring` | 倒入 | 倒油 / 倒料汁 |
  | `tap` | 点击 | 上菜 / 菜单确认 |
- `gesture.js` 的 `GestureHub` 是**进程级单例**：摄像头/模型只初始化一次，全场景共享。
- **判定无阈值**：在正确工位且当前稳定手势 == 该步所需手势，保持动作时长达标即完成。手势中断不清零进度（进度条只增不退）。

### 5.4 透明 PNG 适配器（core/imagefit.js）★

**这是理解所有"图片显示/发光/对齐"的关键。** 美术图四周通常带透明留白，物体本体只占中央一部分。`fitImageToBox(el, src, boxW, boxH, {pad})`：

1. 用 canvas 扫描 alpha 通道，算出"物体非透明区域"的包围盒(bbox)，带缓存。
2. 据此设置 `background-size`/`background-position`，让**物体本体**（而非含留白整图）等比铺满占位框。

效果：物体边缘 ≈ 工位框边缘，不拉伸；配合 CSS `drop-shadow` 实现"沿物体轮廓发光"（选中金光、目标蓝光）。**凡是要保证两张图"大小一致 / 无缝衔接"，都靠统一调用 fitImageToBox + 同盒子 + 同 pad 实现。**

### 5.5 工位布局（data/stations.js）★

所有工位渲染在一条**世界长卷**（宽 1800）里，只渲染一份，整体平移切换视图：

- 备菜区视图 = `translateX(0)` 看世界 `[0,1000]`
- 烹饪区视图 = `translateX(-800)` 看世界 `[800,1800]`
- **共享碗**（备好的菜①②③ / 腌肉碗 / 料汁碗）落在两视图重合区，两边都能看到同一份。

工位字段：`id / name / icon / image / x / y / w / h`(世界坐标,中心锚点) / `areas`(属于哪些视图) / `kind`(ingredient|shared|smart|tool|plate) / `shape` / `bottles`(智能佐料瓶) / `foods`(篮内叠加食材) 等。

主要工位 id：`ing-chili`(辣椒篮) `ing-pork`(肉篮) `ing-egg`(鸡蛋篮) `ing-pidan`(皮蛋篮) `board`(砧板) `wok`(炒锅) `mortar`(擂钵) `plate`(出菜盘) `prepped-1/2/3`(备好的菜①②③) `marinated`(腌肉碗) `sauce`(料汁碗) `seasoning`/`aromatics`(佐料/葱姜蒜) `knife-deco`(装饰菜刀)。

### 5.6 烹饪动画引擎（core/cookfx.js）★

提供一组**纯视觉**函数（与判定解耦），由 CookingScene 按步骤的 `anim` 元数据调用：

| 函数 | 作用 |
|------|------|
| `playChop(el, opts)` | 切菜：刀从右往左剁，原料层逐段裁掉、露出"被切"层，最后显示成品。支持 `fitBox`(与抓取落地图等大)、`opaque`(去白覆盖)。返回 Promise(切完 resolve)。 |
| `playStir(el, opts)` | 搅拌：碗内素材旋转+模糊，结束替换成品。 |
| `playPour(el, opts)` | 倒调料：液体(垂直线+扩散圆)/固体(瓶抖动+颗粒掉落)，落进指定容器。 |
| `playPourSeq(el, opts)` | 多瓶依次倒入同一容器（油→盐→糖→酱），末尾可显示成品。 |
| `playPound(el, opts)` | 擂：擂棒(stick)在擂钵口顺轴向反复捣压，结束淡出。 |
| `cookLayers` | 炒锅炒制图层管理（见下）。 |

**炒制图层 `cookLayers`**：在炒锅内维护多个食材图层叠放（z 序可配）。
- `addLayer(wokEl, type, img, zOverride)` 下锅：图层淡入 + 落入弹跳 + 持续翻炒摇摆，锅铲翻动一次。
- `swapOnToss(type, img)` + `toss(wokEl)`：颠锅时锅上下移动、各层不同幅度上抛，并可在颠锅高点把某层素材替换为新图（如鸡蛋 `chopped_eggs`→`cooking_eggs`，表现炒熟变色）。
- `cookProgress` / `deepen`：随炒制时间/颠锅次数逐渐加深颜色 + 油润高光，表现"菜炒熟"。

---

## 6. CookingScene 详解（核心场景）

`js/scenes/CookingScene.js` 是最复杂的文件，负责把数据层的步骤序列变成可玩的烹饪流程。

### 6.1 运行流程

1. `render()` 构建 DOM：世界长卷(`_buildWorld` 渲染所有工位)、任务清单、手势状态框、炒制倒计时浮层、返回/完成弹窗等。
2. `onEnter()`：重置状态，按 `level.initBowls`/`initWokWater` 预置碗内容与炒锅水效，启动手势，开 60ms tick 循环。
3. `_tick()`：每帧判断"是否在正确工位 + 当前手势是否匹配 + 保持时长是否达标"，达标则 `_completeStep()`。
4. `_completeStep()`：播放手部/特效、调 `_playStepAnim()` 播该步动画、处理碗的盛装/取空、推进到下一步。
5. 到达 `cookStart` 索引前一步 → 进入 **20s 炒制阶段**（`_enterCookPhase`）：随机弹"颠锅"限时音游事件，结束后出菜盘出现成品(`platedDish`)，最后一步"装盘上菜"完成 → `_finish()` 结算。

### 6.2 步骤动画的接入点：`_playStepAnim(step)`

根据 `step.anim.fx` 分发到不同动画，返回 Promise（切菜类播完才 resolve，用于精确控制成品落盘时机）：

| `anim.fx` | 动画 |
|-----------|------|
| `chop` | 单段切菜 |
| `chopSeq` | 多段连切（如先青椒后红椒），`clearGrab` 清除砧板上抓取的食材 |
| `stir` | 搅拌 |
| `pour` | 单瓶倒入（`into` 指定容器，默认当前工位/锅） |
| `pourSeq` | 多瓶依次倒入 |
| `pound` | 擂（擂棒捣压→擂钵出成品停留→转移到出菜盘） |
| `cook` | 下锅炒制图层（`layer` 层名，`z` 叠放序，`img` 图） |

### 6.3 步骤可用的"效果字段"（写在 levels.js 的步骤对象里）

除 `anim` 外，CookingScene 还支持这些声明式效果字段（**这是给步骤"加动画"的完整能力清单**）：

| 字段 | 作用 |
|------|------|
| `fills` / `fillFood` | 完成后把某共享碗标记为"已盛装"，叠上成品图。动画类(chop/stir/pourSeq)会等动画播完再落图。 |
| `empties` | 完成后把某共享碗标记为"已取空"，移除叠图。 |
| `showFood` `{into,img,slot,morphTo,morphDelay,pad,dx,dy,z}` | 在任意工位(擂钵/炒锅等)叠加食材透明图；`morphTo` 做原位渐变(如 green→toast)；`slot` 多食材共存；`z` 图层序。 |
| `hideFood` (id 或 [id]) | 移除某工位的叠加食材层。 |
| `grabFly` `{from,to,img,land,fillBowl,landImg,slot,z,pad,dx,dy,size,duration,morphTo}` | **抓取飞行**：食材从源工位抛物线飞到目标工位。`land`=落地保留；`fillBowl`=落进共享碗；`landImg`=落地后换成另一张图；可数组(同时飞多个，如青+红椒)。为保证"飞行→落地→切菜"大小一致，land 用目标工位盒子+pad 做 fit。 |
| `floatSpawn` `{img,size}` | 生成**屏幕悬浮元素**（挂屏幕坐标，切换备菜/烹饪区始终可见，如生鸡蛋）。 |
| `boilSeq` `{boiling,boilMs,fills,fillFood}` | 水煮序列：悬浮蛋飞入锅→锅内 boiling 图停留 boilMs→消失→碗中出现成品。 |
| `floatClear` | 清除屏幕悬浮元素。 |
| `clearWokWater` | 炒锅水效淡出。 |

### 6.4 关卡级配置字段（写在 levels.js 关卡对象顶层）

| 字段 | 作用 |
|------|------|
| `initBowls: [{id,food}]` | 开局预置某共享碗内容（如擂辣椒皮蛋料汁碗自带料汁）。 |
| `initWokWater: true` | 开局炒锅内 CSS 蓝色高透明水效（金钱蛋水煮用）。 |
| `tossSwap: {type,img}` | 炒制颠锅时把某炒制层替换为新素材。 |
| `platedDish: img` | 炒制完成后出菜盘出现成品图（上菜前预览）。 |
| `cookStart: number` | 炒制阶段起点步骤索引（到此前一步触发 20s 炒制+颠锅）；`-1` 表示无炒制阶段。 |

---

## 7. 数据层字段速查

### 7.1 assets.js
```js
export const IMG = { greenPeppers:'green_peppers.png', wok:'wok.png', ... };
export function img(name){ return encodeURI('./picture/picture/' + name); }
```
- 所有图片文件名集中在 `IMG` 常量表，避免散落字符串拼写错误。
- **铁律**：`IMG` 里的文件名必须与 `picture/picture/` 下的真实文件名（含扩展名）**完全一致**。历史多次 bug 都是 `.jpg`/`.png` 扩展名对不上导致 404、图消失。改图前先 `ls picture/picture/` 核对。

### 7.2 dishes.js
- `DISHES[]`：每道菜 `id/name/nameEn/image/desc/intro/difficulty/playable`。
- `playable:true` = 有可玩关卡（levels.js 里有对应步骤）；`false` = 仅菜谱科普展示。
- `getPlayableDishes()` 供关卡选择用。

### 7.3 levels.js（★最常改）
```js
export const LEVELS = {
  larou: {            // 关卡 id（= dishes.js 的 id）
    id, name,
    initBowls / initWokWater / tossSwap / platedDish,   // 关卡级可选
    steps: [
      { area:'prep'|'cook', station:'工位id', action:'grabbing|chopping|...',
        text:'任务清单文字',
        fills/empties/fillFood/showFood/hideFood/grabFly/floatSpawn/boilSeq/...,  // 效果
        anim:{ fx:'chop|chopSeq|stir|pour|pourSeq|pound|cook', ... } },           // 动画
    ],
    cookStart: 索引,   // 炒制起点；-1=无炒制
  },
};
```
- `ACTIONS`：六种动作的图标/中文。`ACTION_DURATION`：每种动作需保持的时长(ms)。`COOK_PHASE_MS`：炒制阶段总时长(20s)。
- **改流程只改 steps 数组**；新增步骤记得同步更新 `cookStart`（它是数组索引，插入步骤会移位）。

### 7.4 已实现的三个关卡（参考范例）
- `larou`（青辣椒炒肉）：取青椒/肉飞砧板→切→腌→下锅炒制→颠锅→上菜。**抓取飞行 + 切菜 fitGrab 等大衔接**的范例。
- `jinqiandan`（金钱蛋）：屏幕悬浮蛋 + 水煮序列 + 炒锅水效 + 双图层炒制 + 颠锅换蛋 + 出菜盘成品。**最全动画范例**。
- `leijiao-pidan`（擂辣椒皮蛋）：取辣椒/皮蛋飞碗→下锅干烧(green→toast 原位渐变)→飞入擂钵(落地换钵内版)→擂棒捣压出成品→转移出菜盘。**grabFly 高级用法 + playPound 范例**。

---

## 8. 常见扩展任务怎么做

### 新增一道可玩菜
1. `dishes.js`：加一条 `DISHES` 记录，`playable:true`。
2. `assets.js`：把这道菜要用的图片文件名加进 `IMG`（文件先放进 `picture/picture/`）。
3. `levels.js`：在 `LEVELS` 加 `id` 对应的关卡对象，写 `steps` 序列 + 每步的 `anim`/效果字段，设好 `cookStart`。
4. 若需要新工位 → `stations.js` 加工位；若需要新动画类型 → 在 `cookfx.js` 加函数并在 `CookingScene._playStepAnim` 分发。

### 给某步加动画
直接在该步骤对象上加 §6.3 的效果字段或 `anim`，**通常无需改引擎**。已有能力覆盖：飞行、叠加、渐变、切菜、搅拌、倒料、擂、炒制图层、悬浮、水煮等。

### 加一种全新动画
1. `cookfx.js` 写一个 `playXxx(el, opts)`（纯 DOM+CSS 动画，结束自清理，返回 Promise）。
2. `CookingScene._playStepAnim` 加一个 `else if (anim.fx === 'xxx')` 分支。
3. `style.css` 加对应关键帧。

### 新增一个界面
1. `js/scenes/` 写一个继承 `Scene` 的类，实现 `render()`+`onInput()`。
2. `main.js` 里 `sm.register('名字', 你的类)`。
3. 任意场景中 `this.manager.go('名字', 参数)` 跳转。

---

## 9. 重要约定与避坑指南

1. **图片文件名必须与磁盘完全一致**（含扩展名）。`fitImageToBox` 加载失败会移除该层，表现为"图莫名消失"。改图先核对 `picture/picture/` 真实文件名。
2. **"变成一个 / 无缝衔接"必须统一尺寸算法**：前后两张图都用 `fitImageToBox` + **同一盒子(工位 w/h) + 同一 pad**，否则会跳变。切菜的 `fitGrab`/`fitBox`、抓取落地的 land fit 都是为此。
3. **修改 steps 数组后同步 `cookStart`**（索引会因插入/删除步骤而移位）。
4. **动画纯视觉，不参与判定**：判定只看"工位对不对 + 手势对不对 + 时长够不够"。动画失败/缺图不会卡流程。
5. **手势是增强**：任何手势相关代码都要保证 `gesture.available===false` 时游戏仍能用 Enter 走完。
6. **改样式集中在 `css/style.css`**（单文件）。动画关键帧也在这里。
7. **无构建**：改完直接刷新；提交前用 `node --check js/xxx.js` 做语法自检。
8. `.workbuddy/` 是项目数据目录（含 memory），**不要删除**。

---

## 10. 快速上手清单（给接手的 AI）

- 想知道**有哪些菜、哪些可玩** → 读 `js/data/dishes.js`。
- 想知道**某道菜每一步怎么做、放什么图、播什么动画** → 读 `js/data/levels.js` 对应关卡。
- 想知道**工位在哪、叫什么 id** → 读 `js/data/stations.js`。
- 想知道**某个动画怎么实现的** → 读 `js/core/cookfx.js` + `js/scenes/CookingScene.js._playStepAnim`。
- 想知道**图片为什么能精准对齐/发光** → 读 `js/core/imagefit.js`。
- 想知道**手势怎么识别、有哪几种** → 读 `js/core/GestureManager.js`（顶部注释 + `GESTURE_CLASSES` / `ACTION_TO_GESTURE`）。
- 想**加菜/加步骤/加动画** → 看本文档 §8。

> 一句话总结：**引擎（core）提供能力，数据（data/levels.js）描述玩法，场景（CookingScene）把两者粘起来。改玩法改 data，加能力改 core。**
