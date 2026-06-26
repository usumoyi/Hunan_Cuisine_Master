/**
 * progress.js —— 本地进度存储（localStorage）
 *
 * 记录用户通关情况与教程状态，用于：
 *   - 菜谱界面标记"可制作/已通关"
 *   - 首次进入关卡时询问是否需要教程
 *
 * 存储键：hunan_kitchen_progress（JSON）
 *   { cleared: { [dishId]: true }, tutorialDone: bool, everPlayed: bool }
 */
const KEY = 'hunan_kitchen_progress';

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (e) {
    return {};
  }
}
function save(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
}

/** 标记某关卡已通关 */
export function markCleared(dishId) {
  const d = load();
  d.cleared = d.cleared || {};
  d.cleared[dishId] = true;
  d.everPlayed = true;
  save(d);
}

/** 是否已通关某关卡 */
export function isCleared(dishId) {
  const d = load();
  return !!(d.cleared && d.cleared[dishId]);
}

/** 通关关卡数 */
export function clearedCount() {
  const d = load();
  return d.cleared ? Object.keys(d.cleared).length : 0;
}

/** 是否玩过任意关卡（用于首次教程询问） */
export function hasEverPlayed() {
  const d = load();
  return !!d.everPlayed;
}

/** 教程是否看过 */
export function isTutorialDone() {
  const d = load();
  return !!d.tutorialDone;
}
export function markTutorialDone() {
  const d = load();
  d.tutorialDone = true;
  save(d);
}
