/**
 * placeholder.js —— 图片占位工具
 *
 * 设计目的：在真实美术资源到位前，所有"图片实体"都用占位图代替；
 * 当 dishes.js 等数据里的 image 字段填入真实路径后，会自动改用真实图片。
 *
 * 用法：
 *   applyImage(elem, src, label)
 *     - src 有值 → 设为背景图
 *     - src 为空 → 渲染带文字标签的占位色块
 */

import { fitImageToBox } from './imagefit.js';

/** 根据字符串生成稳定的柔和色，保证占位图色彩多样但不刺眼 */
function colorFromString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) % 360;
  }
  return `hsl(${h}, 45%, 62%)`;
}

/**
 * 把图片应用到元素上。
 * @param {HTMLElement} el     目标容器
 * @param {string} src         图片路径，留空则用占位
 * @param {string} label       占位时显示的文字（如菜名）
 */
export function applyImage(el, src, label = '') {
  el.classList.add('img-slot');
  if (src) {
    el.classList.remove('img-slot--placeholder');
    el.style.backgroundImage = `url("${src}")`;
    el.textContent = '';
  } else {
    el.classList.add('img-slot--placeholder');
    el.style.backgroundImage = 'none';
    el.style.background = `linear-gradient(135deg, ${colorFromString(label)}, ${colorFromString(label + 'x')})`;
    el.innerHTML = `<span class="img-slot__label">${label}</span><span class="img-slot__tag">图片占位</span>`;
  }
}

/**
 * 把"菜品成品图"精准摆进圆形盘框：用 fitImageToBox 按图片内容(非透明部分)的包围盒
 * 等比铺满给定方框(= 盘内圆直径)，物体居中、不偏移、不拉伸。
 * 用于关卡选择卡片 / 菜谱详情 / 上菜成功弹窗，保证三处大小位置一致。
 * @param {HTMLElement} el   图片层(方形，边长=盘内圆直径)
 * @param {string} src       图片 URL（空则回退文字占位）
 * @param {string} label     占位文字
 * @param {number} box       方框边长(px)，= el 的宽高
 * @param {number} [pad]     内容相对方框的内边距比例(默认 0.04，几乎贴满圆框)
 */
export function applyDishImage(el, src, label, box, pad = 0.04) {
  el.classList.add('img-slot');
  if (!src) { applyImage(el, '', label); return; }
  el.classList.remove('img-slot--placeholder');
  el.textContent = '';
  // fitImageToBox 会按内容包围盒把物体铺满方框并居中；圆形裁切由 CSS border-radius:50% 完成。
  fitImageToBox(el, src, box, box, { pad }).then((ok) => {
    if (!ok) { el.style.backgroundImage = `url("${src}")`; el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center'; }
  });
}
