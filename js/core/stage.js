/**
 * stage.js —— 16:9 舞台缩放
 *
 * 舞台固定为 1280x720（16:9）的设计分辨率，所有场景按这个坐标系布局。
 * 本模块根据浏览器视口大小，对 #game-stage 做等比缩放并居中，
 * 保证任意窗口尺寸下都维持 16:9，不变形、不裁切。
 */
export const STAGE_W = 1280;
export const STAGE_H = 720;

export function initStage() {
  const stage = document.getElementById('game-stage');

  function resize() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.min(vw / STAGE_W, vh / STAGE_H);
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  }

  window.addEventListener('resize', resize);
  resize();
}
