/**
 * hud.js —— 全局提示条（底部按键提示）
 * 场景进入时调用 setHint([...]) 更新当前可用操作，离场时自动被下个场景覆盖。
 */
const bar = () => document.getElementById('hint-bar');

/**
 * @param {Array<{key:string,label:string}>} items 例如 [{key:'W/S',label:'切换'}, {key:'Enter',label:'确认'}]
 */
export function setHint(items) {
  const el = bar();
  if (!el) return;
  el.innerHTML = items
    .map(
      (it) =>
        `<span class="hint-item"><span class="hint-key">${it.key}</span>${it.label}</span>`
    )
    .join('<span class="hint-sep">·</span>');
}

export function clearHint() {
  const el = bar();
  if (el) el.innerHTML = '';
}
