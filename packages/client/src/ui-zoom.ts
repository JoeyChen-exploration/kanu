// 界面整体放大（2026-12-01 Joey：大屏上字和按钮太小）。按窗口大小算一个倍数套在 .app 上（CSS zoom）：
// 以 1280 × 720 为 1 倍，最大 2 倍，手机等小屏不缩小。倍数写在 :root 的 --ui-zoom。
// zoom 以后，鼠标坐标（clientX）和 getBoundingClientRect 是屏幕像素，而 .app 里元素的 left / top 是放大前的像素：
// 用屏幕坐标去摆位置的地方（拖动影子、放大镜镜片、浮窗、科技树平移）要除以 uiZoom()。
const BASE = { w: 1280, h: 720 };
const MAX = 2;

let current = 1;
export const uiZoom = () => current;

export function installUiZoom() {
  const apply = () => {
    const z = Math.min(MAX, Math.max(1, Math.min(window.innerWidth / BASE.w, window.innerHeight / BASE.h)));
    current = Math.floor(z * 20) / 20;
    document.documentElement.style.setProperty('--ui-zoom', String(current));
  };
  apply();
  window.addEventListener('resize', apply);
}
