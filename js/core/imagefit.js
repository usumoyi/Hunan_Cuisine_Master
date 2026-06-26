/**
 * imagefit.js —— 透明 PNG「物体精准对齐占位框」适配器
 *
 * 解决的问题：
 *   美术图（砧板/碗/锅…）四周通常带透明留白，物体本体只占图片中央一部分。
 *   - 若用 background-size: contain，会把【含留白的整张图】塞进占位框，
 *     导致物体本体比占位框小，物体边缘与占位框不重合。
 *   - 若用 cover，会裁切并拉伸。
 *
 * 本模块做法：
 *   1) 加载图片后用 canvas 扫描 alpha 通道，算出「物体非透明区域」的包围盒(bbox)。
 *   2) 据此计算 background-size + background-position，使【物体 bbox】等比铺满占位框，
 *      留白被推到盒子外（background 被裁到 border-box，自动丢弃）。
 *   => 物体边缘 ≈ 占位框边缘（重合）；不拉伸；配合 drop-shadow 即沿物体轮廓发光。
 *
 * 性能：每张图的 bbox 只在首次加载时用缩略采样算一次并缓存；后续零开销。
 */

/** src -> { x, y, w, h, nw, nh }  归一化包围盒(0..1) + 自然像素宽高 */
const _bboxCache = new Map();
/** 正在计算中的 Promise，避免并发重复探测 */
const _pending = new Map();

/** 探测某图片的物体 alpha 包围盒（缩略采样，带缓存）。失败返回 null。 */
export function getAlphaBBox(src) {
  if (!src) return Promise.resolve(null);
  if (_bboxCache.has(src)) return Promise.resolve(_bboxCache.get(src));
  if (_pending.has(src)) return _pending.get(src);

  const p = new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      let box;
      try {
        const nw = im.naturalWidth || im.width;
        const nh = im.naturalHeight || im.height;
        // 缩略采样：最长边压到 ~160px，足够精确算比例，且扫描极快
        const maxSide = 160;
        const s = Math.min(1, maxSide / Math.max(nw, nh));
        const w = Math.max(1, Math.round(nw * s));
        const h = Math.max(1, Math.round(nh * s));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(im, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const ALPHA = 16;   // 透明阈值，过滤极淡的抗锯齿杂边
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > ALPHA) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < 0) {
          // 整张透明：退化为整图
          box = { x: 0, y: 0, w: 1, h: 1, nw, nh };
        } else {
          box = {
            x: minX / w,
            y: minY / h,
            w: (maxX - minX + 1) / w,
            h: (maxY - minY + 1) / h,
            nw, nh,
          };
        }
      } catch (e) {
        // getImageData 在跨域污染时会抛错；退化为整图
        box = { x: 0, y: 0, w: 1, h: 1, nw: im.naturalWidth || 1, nh: im.naturalHeight || 1 };
      }
      _bboxCache.set(src, box);
      _pending.delete(src);
      resolve(box);
    };
    im.onerror = () => {
      _pending.delete(src);
      resolve(null);   // 加载失败（如路径 404）
    };
    im.src = src;
  });
  _pending.set(src, p);
  return p;
}

/**
 * 把图片中的「物体」精准铺进占位框。
 * @param {HTMLElement} el     目标层（.station__img）
 * @param {string} src         图片 URL
 * @param {number} boxW        占位框宽（px，= 工位 w）
 * @param {number} boxH        占位框高（px，= 工位 h）
 * @param {object} [opts]
 *   fit: 'contain'(默认,等比不裁) | 'cover'(等比铺满,可能裁物体边) | 'fill'(拉伸贴合)
 *   pad: 0..0.3 物体相对占位框的内边距比例（默认 0 = 完全贴框重合）
 * @returns {Promise<boolean>}  true=成功适配；false=加载失败（调用方应回退占位）
 */
export async function fitImageToBox(el, src, boxW, boxH, opts = {}) {
  const box = await getAlphaBBox(src);
  if (!box) return false;

  const fit = opts.fit || 'contain';
  const pad = Math.max(0, Math.min(0.3, opts.pad || 0));
  const cw = boxW, ch = boxH;
  // 物体在原图中的自然像素尺寸
  const objNW = box.w * box.nw;
  const objNH = box.h * box.nh;
  const objAR = objNW / objNH;            // 物体宽高比
  // 目标可用区域（去内边距）
  const targetW = cw * (1 - 2 * pad);
  const targetH = ch * (1 - 2 * pad);
  const boxAR = targetW / targetH;

  // 物体在容器中的显示尺寸
  let dispW, dispH;
  if (fit === 'fill') {
    dispW = targetW; dispH = targetH;     // 拉伸贴合
  } else if (fit === 'cover') {
    if (objAR > boxAR) { dispH = targetH; dispW = targetH * objAR; }
    else { dispW = targetW; dispH = targetW / objAR; }
  } else { // contain（默认，不裁不拉伸）
    if (objAR > boxAR) { dispW = targetW; dispH = targetW / objAR; }
    else { dispH = targetH; dispW = targetH * objAR; }
  }

  // 由「物体显示尺寸」反推「整张背景图显示尺寸」
  const bgW = dispW / box.w;
  const bgH = dispH / box.h;
  // 物体居中 → 计算背景图左上角相对容器左上角的偏移
  const posX = (cw - dispW) / 2 - bgW * box.x;
  const posY = (ch - dispH) / 2 - bgH * box.y;

  // 清掉占位渐变/文字，写入精准背景
  el.classList.remove('img-slot--placeholder');
  el.innerHTML = '';
  el.style.background = '';
  el.style.backgroundImage = `url("${src}")`;
  el.style.backgroundRepeat = 'no-repeat';
  el.style.backgroundSize = `${bgW.toFixed(2)}px ${bgH.toFixed(2)}px`;
  el.style.backgroundPosition = `${posX.toFixed(2)}px ${posY.toFixed(2)}px`;
  return true;
}

/** 预热一批图片的 bbox 缓存（可在预加载阶段调用，进游戏零卡顿） */
export function prefitImages(srcList) {
  return Promise.all((srcList || []).filter(Boolean).map((s) => getAlphaBBox(s)));
}
